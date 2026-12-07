using Domain.Common;

namespace Domain.Users
{
    public class Employee : BaseEntity
    {
        public string EmployeeCode { get; private set; }

        public string FullName { get; private set; }

        public string Department { get; private set; }

        public string? Position { get; private set; }

        public string? Email { get; private set; }

        public string? Phone { get; private set; }

        public DateTime? HireDate { get; private set; }

        public bool IsActive { get; private set; } = true;

        private Employee()
        {
        }

        public Employee(string code, string name, string department)
        {
            EmployeeCode = code;
            FullName = name;
            Department = department;
        }

        public void SetDetails(string? position, string? email, string? phone, DateTime? hireDate, bool isActive = true)
        {
            Position = position;
            Email = email;
            Phone = phone;
            HireDate = hireDate;
            IsActive = isActive;
        }

        public void Update(string employeeCode, string fullName, string department, string? position, string? email, string? phone, DateTime? hireDate, bool isActive)
        {
            EmployeeCode = employeeCode;
            FullName = fullName;
            Department = department;
            Position = position;
            Email = email;
            Phone = phone;
            HireDate = hireDate;
            IsActive = isActive;
            MarkUpdated();
        }
    }
}
