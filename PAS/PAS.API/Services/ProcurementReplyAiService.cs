using System.Globalization;
using System.Net.Http.Headers;
using System.Net.Security;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Options;
using PAS.API.Configurations;

namespace PAS.API.Services;

public record IncomingEmailReply(
    string MessageId,
    string FromEmail,
    string Subject,
    string BodyText,
    DateTime SentUtc);

public record AiReplyClassification(
    string Decision,
    double Confidence,
    string Summary,
    string Engine);

public class ProcurementReplyAiService
{
    private readonly EmailSettings _emailSettings;
    private readonly IConfiguration _configuration;
    private readonly ILogger<ProcurementReplyAiService> _logger;

    public ProcurementReplyAiService(
        IOptions<EmailSettings> emailSettings,
        IConfiguration configuration,
        ILogger<ProcurementReplyAiService> logger)
    {
        _emailSettings = emailSettings.Value;
        _configuration = configuration;
        _logger = logger;
    }

    public async Task<List<IncomingEmailReply>> FetchRecentRepliesAsync(
        DateTime sinceUtc,
        CancellationToken ct = default)
    {
        var results = new List<IncomingEmailReply>();
        var username = _emailSettings.Username?.Trim();
        var password = _emailSettings.Password?.Trim();

        if (string.IsNullOrWhiteSpace(username) || string.IsNullOrWhiteSpace(password))
        {
            _logger.LogDebug("EmailSettings credentials not configured; skipping IMAP inbox check.");
            return results;
        }

        var imapHost = _configuration["EmailSettings:ImapServer"]
                       ?? (_emailSettings.SmtpServer.Contains("gmail", StringComparison.OrdinalIgnoreCase)
                           ? "imap.gmail.com"
                           : _emailSettings.SmtpServer.Replace("smtp.", "imap.", StringComparison.OrdinalIgnoreCase));
        var imapPort = int.TryParse(_configuration["EmailSettings:ImapPort"], out var cfgPort) ? cfgPort : 993;

        try
        {
            using var tcp = new TcpClient();
            using var timeoutCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
            timeoutCts.CancelAfter(TimeSpan.FromSeconds(20));

            await tcp.ConnectAsync(imapHost, imapPort, timeoutCts.Token);
            using var ssl = new SslStream(tcp.GetStream(), false);
            await ssl.AuthenticateAsClientAsync(imapHost);

            var imap = new SimpleImapReader(ssl);
            var greeting = await imap.ReadLineAsync(timeoutCts.Token);
            if (greeting == null || !greeting.StartsWith("* OK", StringComparison.OrdinalIgnoreCase))
            {
                _logger.LogWarning("Unexpected IMAP greeting from {Host}: {Greeting}", imapHost, greeting);
                return results;
            }

            var loginResp = await imap.SendCommandAsync("A001", $"LOGIN \"{EscapeImapString(username)}\" \"{EscapeImapString(password)}\"", timeoutCts.Token);
            if (!loginResp.Any(l => l.StartsWith("A001 OK", StringComparison.OrdinalIgnoreCase)))
            {
                _logger.LogWarning("IMAP authentication failed for {User}.", username);
                return results;
            }

            var examineResp = await imap.SendCommandAsync("A002", "EXAMINE INBOX", timeoutCts.Token);
            if (!examineResp.Any(l => l.StartsWith("A002 OK", StringComparison.OrdinalIgnoreCase)))
            {
                await imap.SendCommandAsync("A999", "LOGOUT", CancellationToken.None);
                return results;
            }

            var sinceStr = sinceUtc.ToUniversalTime().AddDays(-1).ToString("dd-MMM-yyyy", CultureInfo.InvariantCulture);
            var searchResp = await imap.SendCommandAsync("A003", $"SEARCH SINCE {sinceStr}", timeoutCts.Token);
            var ids = new List<int>();
            foreach (var line in searchResp)
            {
                if (line.StartsWith("* SEARCH", StringComparison.OrdinalIgnoreCase))
                {
                    var tokens = line["* SEARCH".Length..].Split(' ', StringSplitOptions.RemoveEmptyEntries);
                    foreach (var t in tokens)
                    {
                        if (int.TryParse(t, out var seq))
                            ids.Add(seq);
                    }
                }
            }

            // Inspect newest 30 messages
            var recentIds = ids.OrderByDescending(i => i).Take(30).ToList();
            var cmdIndex = 4;
            foreach (var seq in recentIds)
            {
                var tag = $"A{cmdIndex++:D3}";
                var raw = await imap.FetchRawLiteralCommandAsync(tag, $"FETCH {seq} (BODY.PEEK[HEADER.FIELDS (FROM TO SUBJECT DATE MESSAGE-ID IN-REPLY-TO REFERENCES)] BODY.PEEK[TEXT]<0.16384>)", timeoutCts.Token);
                var parsed = ParseImapFetch(raw);
                if (parsed != null && !IsOwnOutboundCopy(parsed.FromEmail))
                {
                    results.Add(parsed);
                }
            }

            await imap.SendCommandAsync("A999", "LOGOUT", CancellationToken.None);
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Failed to read IMAP replies from {Host}", imapHost);
        }

        return results;
    }

    public bool IsMatchForRequisition(
        IncomingEmailReply reply,
        string requisitionNumber,
        string companyEmail,
        string companyName,
        DateTime? emailSentAt)
    {
        if (emailSentAt.HasValue && reply.SentUtc < emailSentAt.Value.AddMinutes(-5))
        {
            return false;
        }

        if (!string.IsNullOrWhiteSpace(requisitionNumber) &&
            (reply.Subject.Contains(requisitionNumber, StringComparison.OrdinalIgnoreCase) ||
             reply.BodyText.Contains(requisitionNumber, StringComparison.OrdinalIgnoreCase)))
        {
            return true;
        }

        if (!string.IsNullOrWhiteSpace(companyEmail) &&
            reply.FromEmail.Equals(companyEmail.Trim(), StringComparison.OrdinalIgnoreCase))
        {
            return true;
        }

        return false;
    }

    public async Task<AiReplyClassification> ClassifyReplyAsync(
        string subject,
        string replyBody,
        string companyName,
        string requisitionNumber,
        CancellationToken ct = default)
    {
        var cleanedBody = StripQuotedReplyHistory(replyBody);
        var combined = $"Subject: {subject}\nBody:\n{cleanedBody}";

        var geminiKey = (_configuration["AiSettings:GeminiApiKey"] ?? Environment.GetEnvironmentVariable("GEMINI_API_KEY") ?? string.Empty).Trim();
        if (!string.IsNullOrWhiteSpace(geminiKey))
        {
            var llm = await TryClassifyWithGeminiAsync(geminiKey, combined, companyName, requisitionNumber, ct);
            if (llm != null) return llm;
        }

        var openAiKey = (_configuration["AiSettings:OpenAiApiKey"] ?? Environment.GetEnvironmentVariable("OPENAI_API_KEY") ?? string.Empty).Trim();
        if (!string.IsNullOrWhiteSpace(openAiKey))
        {
            var llm = await TryClassifyWithOpenAiAsync(openAiKey, combined, companyName, requisitionNumber, ct);
            if (llm != null) return llm;
        }

        return ClassifyDeterministic(subject, cleanedBody);
    }

    private async Task<AiReplyClassification?> TryClassifyWithGeminiAsync(
        string apiKey,
        string emailContent,
        string companyName,
        string reqNumber,
        CancellationToken ct)
    {
        try
        {
            using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(12) };
            var model = _configuration["AiSettings:GeminiModel"] ?? "gemini-2.0-flash";
            var url = $"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={Uri.EscapeDataString(apiKey)}";

            var prompt = $@"You are a procurement email analyst for an inventory/asset system.
Classify the supplier's email reply regarding Purchase Requisition {reqNumber} from {companyName} into exactly ONE status:
- ""Approved"": Supplier confirms/accepts/approves fulfilling or delivering the requested items.
- ""Rejected"": Supplier declines, rejects, refuses, or says the items are out of stock / cannot deliver.
- ""Pending"": Reply is unclear, asks for clarification, says they are checking/reviewing, or has no final decision yet.

Return STRICT JSON only: {{""decision"":""Approved|Rejected|Pending"",""confidence"":0.92,""summary"":""short one-sentence reason""}}

Email:
{emailContent}";

            var payload = new
            {
                contents = new[]
                {
                    new { parts = new[] { new { text = prompt } } }
                }
            };

            var reqMsg = new HttpRequestMessage(HttpMethod.Post, url)
            {
                Content = new StringContent(JsonSerializer.Serialize(payload), Encoding.UTF8, "application/json")
            };
            var resp = await http.SendAsync(reqMsg, ct);
            if (!resp.IsSuccessStatusCode) return null;

            var json = await resp.Content.ReadAsStringAsync(ct);
            using var doc = JsonDocument.Parse(json);
            var text = doc.RootElement
                .GetProperty("candidates")[0]
                .GetProperty("content")
                .GetProperty("parts")[0]
                .GetProperty("text")
                .GetString();

            return ParseAiJsonDecision(text, "Gemini AI");
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Gemini classification failed; falling back to local semantic analyzer.");
            return null;
        }
    }

    private async Task<AiReplyClassification?> TryClassifyWithOpenAiAsync(
        string apiKey,
        string emailContent,
        string companyName,
        string reqNumber,
        CancellationToken ct)
    {
        try
        {
            using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(12) };
            http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", apiKey);

            var payload = new
            {
                model = _configuration["AiSettings:OpenAiModel"] ?? "gpt-4o-mini",
                temperature = 0,
                messages = new[]
                {
                    new
                    {
                        role = "system",
                        content = "Classify supplier requisition reply emails into Approved, Rejected, or Pending. Reply strictly with JSON: {\"decision\":\"Approved|Rejected|Pending\",\"confidence\":0.9,\"summary\":\"short reason\"}"
                    },
                    new
                    {
                        role = "user",
                        content = $"Requisition: {reqNumber}, Supplier: {companyName}\n\n{emailContent}"
                    }
                }
            };

            var resp = await http.PostAsync(
                "https://api.openai.com/v1/chat/completions",
                new StringContent(JsonSerializer.Serialize(payload), Encoding.UTF8, "application/json"),
                ct);
            if (!resp.IsSuccessStatusCode) return null;

            var json = await resp.Content.ReadAsStringAsync(ct);
            using var doc = JsonDocument.Parse(json);
            var text = doc.RootElement
                .GetProperty("choices")[0]
                .GetProperty("message")
                .GetProperty("content")
                .GetString();

            return ParseAiJsonDecision(text, "OpenAI");
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "OpenAI classification failed; falling back to local semantic analyzer.");
            return null;
        }
    }

    private static AiReplyClassification? ParseAiJsonDecision(string? rawText, string engine)
    {
        if (string.IsNullOrWhiteSpace(rawText)) return null;
        var match = Regex.Match(rawText, @"\{[\s\S]*\}");
        if (!match.Success) return null;

        try
        {
            using var doc = JsonDocument.Parse(match.Value);
            var root = doc.RootElement;
            var rawDec = root.TryGetProperty("decision", out var d) ? (d.GetString() ?? "") : "";
            var decision = NormalizeDecision(rawDec);
            if (decision == null) return null;

            var conf = root.TryGetProperty("confidence", out var c) && c.TryGetDouble(out var cv) ? Math.Clamp(cv, 0.5, 0.99) : 0.88;
            var summary = root.TryGetProperty("summary", out var s) ? (s.GetString() ?? $"AI classified supplier reply as {decision}.") : $"AI classified supplier reply as {decision}.";
            return new AiReplyClassification(decision, conf, summary, engine);
        }
        catch
        {
            return null;
        }
    }

    public static AiReplyClassification ClassifyDeterministic(string subject, string cleanedBody)
    {
        var text = $"{subject}\n{cleanedBody}".Trim();
        var lower = text.ToLowerInvariant();

        if (string.IsNullOrWhiteSpace(lower))
        {
            return new AiReplyClassification("Pending", 0.60, "Reply email had no readable decision content yet.", "PAS Email AI");
        }

        var rejectPhrases = new (string Phrase, int Weight, string Label)[]
        {
            ("not approved", 5, "explicit non-approval"),
            ("cannot approve", 5, "cannot approve"),
            ("unable to approve", 5, "unable to approve"),
            ("cannot confirm", 4, "cannot confirm"),
            ("unable to fulfill", 5, "unable to fulfill"),
            ("cannot fulfill", 5, "cannot fulfill"),
            ("cannot supply", 5, "cannot supply"),
            ("unable to supply", 5, "unable to supply"),
            ("cannot deliver", 5, "cannot deliver"),
            ("out of stock", 4, "items out of stock"),
            ("not available", 4, "items unavailable"),
            ("unavailable", 3, "items unavailable"),
            ("no stock", 4, "no stock"),
            ("rejected", 5, "order rejected"),
            ("reject", 4, "order rejected"),
            ("declined", 5, "order declined"),
            ("decline", 4, "order declined"),
            ("regret to inform", 4, "regret notice"),
            ("sorry we cannot", 4, "apology refusal"),
            ("do not accept", 4, "non-acceptance"),
            ("not possible", 3, "not possible"),
            ("cancel", 3, "cancellation"),
        };

        var approvePhrases = new (string Phrase, int Weight, string Label)[]
        {
            ("approved", 5, "explicit approval"),
            ("approve", 4, "approval"),
            ("accepted", 5, "order accepted"),
            ("accept", 4, "order acceptance"),
            ("confirmed", 5, "order confirmed"),
            ("confirm", 4, "confirmation"),
            ("we will supply", 5, "supply commitment"),
            ("we can supply", 5, "supply commitment"),
            ("will deliver", 5, "delivery commitment"),
            ("ready to deliver", 5, "ready for delivery"),
            ("ready for delivery", 5, "ready for delivery"),
            ("ready to ship", 4, "ready to ship"),
            ("dispatched", 4, "dispatched"),
            ("can fulfill", 4, "can fulfill"),
            ("will fulfill", 4, "will fulfill"),
            ("agreed", 3, "agreement"),
            ("proceed", 3, "proceeding with order"),
            ("available and ready", 4, "stock available and ready"),
            ("yes we have", 4, "confirmed stock availability"),
        };

        var pendingPhrases = new (string Phrase, int Weight, string Label)[]
        {
            ("pending", 4, "marked pending"),
            ("checking stock", 4, "checking stock"),
            ("checking availability", 4, "checking availability"),
            ("will get back to you", 4, "awaiting follow-up"),
            ("under review", 4, "under review"),
            ("reviewing", 3, "reviewing request"),
            ("need more information", 4, "clarification requested"),
            ("please clarify", 4, "clarification requested"),
            ("let you know", 3, "awaiting confirmation"),
        };

        int approveScore = 0;
        int rejectScore = 0;
        int pendingScore = 0;
        var matchedApprove = new List<string>();
        var matchedReject = new List<string>();
        var matchedPending = new List<string>();

        foreach (var (phrase, weight, label) in rejectPhrases)
        {
            if (ContainsWholePhrase(lower, phrase))
            {
                rejectScore += weight;
                matchedReject.Add(label);
            }
        }

        foreach (var (phrase, weight, label) in approvePhrases)
        {
            if (ContainsWholePhrase(lower, phrase))
            {
                // Skip if negated right before the keyword (e.g. "not confirmed", "not accepted")
                if (Regex.IsMatch(lower, $@"\b(not|no|never|cannot|can't|won't|unable to)\s+{Regex.Escape(phrase)}\b"))
                {
                    rejectScore += weight;
                    matchedReject.Add($"negated {label}");
                    continue;
                }
                approveScore += weight;
                matchedApprove.Add(label);
            }
        }

        foreach (var (phrase, weight, label) in pendingPhrases)
        {
            if (ContainsWholePhrase(lower, phrase))
            {
                pendingScore += weight;
                matchedPending.Add(label);
            }
        }

        if (pendingScore > approveScore && pendingScore >= rejectScore && pendingScore >= 4)
        {
            return new AiReplyClassification(
                "Pending",
                Math.Min(0.90, 0.65 + pendingScore * 0.04),
                $"AI detected tentative/pending response ({string.Join(", ", matchedPending.Distinct().Take(2))}).",
                "PAS Email AI");
        }

        if (rejectScore > approveScore && rejectScore >= 3)
        {
            return new AiReplyClassification(
                "Rejected",
                Math.Min(0.96, 0.70 + (rejectScore - approveScore) * 0.05),
                $"AI detected supplier rejection ({string.Join(", ", matchedReject.Distinct().Take(2))}).",
                "PAS Email AI");
        }

        if (approveScore > rejectScore && approveScore >= 3)
        {
            return new AiReplyClassification(
                "Approved",
                Math.Min(0.96, 0.70 + (approveScore - rejectScore) * 0.05),
                $"AI detected supplier approval ({string.Join(", ", matchedApprove.Distinct().Take(2))}).",
                "PAS Email AI");
        }

        return new AiReplyClassification(
            "Pending",
            0.62,
            "Reply received, but no clear approval or rejection decision was found yet.",
            "PAS Email AI");
    }

    private static bool ContainsWholePhrase(string haystack, string phrase) =>
        Regex.IsMatch(haystack, $@"\b{Regex.Escape(phrase)}\b");

    private static string? NormalizeDecision(string raw)
    {
        return raw.Trim().ToLowerInvariant() switch
        {
            "approved" => "Approved",
            "rejected" => "Rejected",
            "pending" => "Pending",
            _ => null
        };
    }

    public static string StripQuotedReplyHistory(string body)
    {
        if (string.IsNullOrWhiteSpace(body)) return string.Empty;

        var lines = body.Replace("\r\n", "\n").Split('\n');
        var kept = new List<string>();
        foreach (var line in lines)
        {
            var trimmed = line.Trim();
            if (trimmed.StartsWith("On ", StringComparison.OrdinalIgnoreCase) && trimmed.EndsWith("wrote:", StringComparison.OrdinalIgnoreCase))
                break;
            if (trimmed.StartsWith("-----Original Message-----", StringComparison.OrdinalIgnoreCase))
                break;
            if (trimmed.StartsWith("From:", StringComparison.OrdinalIgnoreCase) && kept.Count > 0)
                break;
            if (trimmed.StartsWith(">"))
                continue;
            kept.Add(line);
        }
        return string.Join("\n", kept).Trim();
    }

    private bool IsOwnOutboundCopy(string fromEmail)
    {
        if (string.IsNullOrWhiteSpace(fromEmail)) return false;
        return fromEmail.Equals(_emailSettings.SenderEmail?.Trim(), StringComparison.OrdinalIgnoreCase) ||
               fromEmail.Equals(_emailSettings.Username?.Trim(), StringComparison.OrdinalIgnoreCase);
    }

    private static string EscapeImapString(string value) =>
        value.Replace("\\", "\\\\").Replace("\"", "\\\"");

    private static IncomingEmailReply? ParseImapFetch(string raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;

        var headerMatch = Regex.Match(raw, @"From:[\s\S]*?(?=\r?\n\r?\n)", RegexOptions.IgnoreCase);
        var fromRaw = ExtractHeader(raw, "From");
        var subject = DecodeMimeWords(ExtractHeader(raw, "Subject"));
        var dateRaw = ExtractHeader(raw, "Date");
        var msgId = ExtractHeader(raw, "Message-ID");

        var fromEmail = fromRaw;
        var emailInAngles = Regex.Match(fromRaw, @"<([^>]+)>");
        if (emailInAngles.Success)
        {
            fromEmail = emailInAngles.Groups[1].Value.Trim();
        }
        else
        {
            var plainEmail = Regex.Match(fromRaw, @"[A-Z0-9._%+\-]+@[A-Z0-9.\-]+\.[A-Z]{2,}", RegexOptions.IgnoreCase);
            if (plainEmail.Success) fromEmail = plainEmail.Value.Trim();
        }

        var sentUtc = DateTime.UtcNow;
        if (!string.IsNullOrWhiteSpace(dateRaw))
        {
            var cleanedDate = Regex.Replace(dateRaw, @"\s*\([^)]*\)\s*$", "").Trim();
            if (DateTimeOffset.TryParse(cleanedDate, CultureInfo.InvariantCulture, DateTimeStyles.AllowWhiteSpaces, out var dto))
            {
                sentUtc = dto.UtcDateTime;
            }
        }

        var bodyText = ExtractBodyFromImapRaw(raw);
        if (string.IsNullOrWhiteSpace(fromEmail) && string.IsNullOrWhiteSpace(subject))
            return null;

        return new IncomingEmailReply(msgId, fromEmail, subject, bodyText, sentUtc);
    }

    private static string ExtractHeader(string raw, string name)
    {
        var m = Regex.Match(raw, $@"(?im)^{Regex.Escape(name)}:\s*(.+?)(?=\r?\n[^\s]|\r?\n\r?\n|$)", RegexOptions.Singleline);
        if (!m.Success) return string.Empty;
        return Regex.Replace(m.Groups[1].Value, @"\r?\n\s+", " ").Trim();
    }

    private static string DecodeMimeWords(string input)
    {
        if (string.IsNullOrWhiteSpace(input)) return string.Empty;
        return Regex.Replace(input, @"=\?([^?]+)\?([BbQq])\?([^?]+)\?=", m =>
        {
            try
            {
                var charset = Encoding.GetEncoding(m.Groups[1].Value);
                var enc = m.Groups[2].Value.ToUpperInvariant();
                var data = m.Groups[3].Value;
                if (enc == "B")
                {
                    return charset.GetString(Convert.FromBase64String(data));
                }
                data = data.Replace("_", " ");
                return DecodeQuotedPrintable(data, charset);
            }
            catch
            {
                return m.Value;
            }
        });
    }

    private static string ExtractBodyFromImapRaw(string raw)
    {
        var textMarker = raw.IndexOf("BODY[TEXT]", StringComparison.OrdinalIgnoreCase);
        var textSection = textMarker >= 0 ? raw[textMarker..] : raw;

        // Try extracting multipart text/plain first
        var plainMatch = Regex.Match(textSection, @"Content-Type:\s*text/plain[^\r\n]*(?:\r?\n[^\r\n]+)*\r?\n\r?\n([\s\S]*?)(?=\r?\n--[A-Za-z0-9'()+_,\-./:=? ]+|\)\r?\nA\d{3} |$)", RegexOptions.IgnoreCase);
        if (plainMatch.Success)
        {
            var blankIdx = plainMatch.Value.IndexOf("\n\n", StringComparison.Ordinal);
            var headerBlock = blankIdx >= 0 ? plainMatch.Value[..blankIdx] : plainMatch.Value[..Math.Min(plainMatch.Value.Length, 400)];
            var decoded = DecodeTransferContent(plainMatch.Groups[1].Value, headerBlock);
            return decoded.Trim();
        }

        // Fall back to text/html and strip tags
        var htmlMatch = Regex.Match(textSection, @"Content-Type:\s*text/html[^\r\n]*(?:\r?\n[^\r\n]+)*\r?\n\r?\n([\s\S]*?)(?=\r?\n--[A-Za-z0-9'()+_,\-./:=? ]+|\)\r?\nA\d{3} |$)", RegexOptions.IgnoreCase);
        if (htmlMatch.Success)
        {
            var decoded = DecodeTransferContent(htmlMatch.Groups[1].Value, htmlMatch.Value);
            return StripHtml(decoded);
        }

        // Plain single-part email text body
        var firstBlank = textSection.IndexOf("\r\n\r\n", StringComparison.Ordinal);
        if (firstBlank >= 0)
        {
            var slice = textSection[(firstBlank + 4)..];
            slice = Regex.Replace(slice, @"\)\r?\nA\d{3}\s+OK[\s\S]*$", "");
            return StripHtml(DecodeTransferContent(slice, textSection[..firstBlank]));
        }

        return StripHtml(textSection);
    }

    private static string DecodeTransferContent(string content, string headers)
    {
        if (headers.Contains("base64", StringComparison.OrdinalIgnoreCase))
        {
            try
            {
                var cleanB64 = Regex.Replace(content, @"\s+", "");
                return Encoding.UTF8.GetString(Convert.FromBase64String(cleanB64));
            }
            catch { }
        }
        if (headers.Contains("quoted-printable", StringComparison.OrdinalIgnoreCase))
        {
            return DecodeQuotedPrintable(content, Encoding.UTF8);
        }
        return content;
    }

    private static string DecodeQuotedPrintable(string input, Encoding encoding)
    {
        var normalized = input.Replace("=\r\n", "").Replace("=\n", "");
        var bytes = new List<byte>(normalized.Length);
        for (int i = 0; i < normalized.Length; i++)
        {
            if (normalized[i] == '=' && i + 2 < normalized.Length &&
                byte.TryParse(normalized.Substring(i + 1, 2), NumberStyles.HexNumber, CultureInfo.InvariantCulture, out var b))
            {
                bytes.Add(b);
                i += 2;
            }
            else
            {
                bytes.Add((byte)normalized[i]);
            }
        }
        return encoding.GetString(bytes.ToArray());
    }

    private static string StripHtml(string input)
    {
        var noTags = Regex.Replace(input, @"<[^>]+>", " ");
        noTags = System.Net.WebUtility.HtmlDecode(noTags);
        return Regex.Replace(noTags, @"[ \t]{2,}", " ").Trim();
    }

    private sealed class SimpleImapReader
    {
        private readonly Stream _stream;
        private readonly StreamWriter _writer;

        public SimpleImapReader(Stream stream)
        {
            _stream = stream;
            _writer = new StreamWriter(stream, new UTF8Encoding(false), leaveOpen: true) { AutoFlush = true, NewLine = "\r\n" };
        }

        public async Task<string?> ReadLineAsync(CancellationToken ct)
        {
            var ms = new MemoryStream();
            var buf = new byte[1];
            while (true)
            {
                var read = await _stream.ReadAsync(buf, 0, 1, ct);
                if (read == 0) break;
                if (buf[0] == '\n') break;
                if (buf[0] != '\r') ms.WriteByte(buf[0]);
            }
            if (ms.Length == 0) return null;
            return Encoding.UTF8.GetString(ms.ToArray());
        }

        public async Task<List<string>> SendCommandAsync(string tag, string command, CancellationToken ct)
        {
            await _writer.WriteLineAsync($"{tag} {command}");
            var lines = new List<string>();
            while (true)
            {
                var line = await ReadLineAsync(ct);
                if (line == null) break;
                lines.Add(line);
                if (line.StartsWith(tag + " ", StringComparison.OrdinalIgnoreCase)) break;
            }
            return lines;
        }

        public async Task<string> FetchRawLiteralCommandAsync(string tag, string command, CancellationToken ct)
        {
            await _writer.WriteLineAsync($"{tag} {command}");
            var sb = new StringBuilder();
            while (true)
            {
                var line = await ReadLineAsync(ct);
                if (line == null) break;
                sb.AppendLine(line);

                // If line ends with IMAP literal count {N}, read N exact bytes
                var lit = Regex.Match(line, @"\{(\d+)\}$");
                if (lit.Success && int.TryParse(lit.Groups[1].Value, out var len) && len > 0)
                {
                    var buffer = new byte[len];
                    var total = 0;
                    while (total < len)
                    {
                        var r = await _stream.ReadAsync(buffer, total, len - total, ct);
                        if (r == 0) break;
                        total += r;
                    }
                    sb.Append(Encoding.UTF8.GetString(buffer, 0, total));
                }

                if (line.StartsWith(tag + " ", StringComparison.OrdinalIgnoreCase))
                    break;
            }
            return sb.ToString();
        }
    }
}
