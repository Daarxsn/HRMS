# 06 — Screen inventory

Generated from `client/src/app/**/page.tsx` on 2026-12-19. The repository is authoritative (§5.3).

| # | Route | Group | Authorized roles | Client component |
|---:|---|---|---|---|
| 1 | `/` | portal | EMPLOYEE, INTERN, ADMIN, SUPER_ADMIN | `EmployeeHomeClient` |
| 2 | `/admin` | admin | ADMIN, SUPER_ADMIN | `AdminHomeClient` |
| 3 | `/admin-attendance` | admin | ADMIN, SUPER_ADMIN | `(inline / redirect)` |
| 4 | `/admin/approvals` | admin | ADMIN, SUPER_ADMIN | `ApprovalsClient` |
| 5 | `/admin/attendance` | admin | ADMIN, SUPER_ADMIN | `AdminAttendanceClient` |
| 6 | `/admin/audit` | admin | ADMIN, SUPER_ADMIN | `AuditClient` |
| 7 | `/admin/calendar` | admin | ADMIN, SUPER_ADMIN | `(inline / redirect)` |
| 8 | `/admin/hr/[[...subTab]]` | admin | ADMIN, SUPER_ADMIN | `EnterpriseHrClient` |
| 9 | `/admin/reports` | admin | ADMIN, SUPER_ADMIN | `ReportsClient` |
| 10 | `/admin/settings` | admin | ADMIN, SUPER_ADMIN | `SettingsClient` |
| 11 | `/admin/team` | admin | ADMIN, SUPER_ADMIN | `TeamClient` |
| 12 | `/admin/team/[id]` | admin | ADMIN, SUPER_ADMIN | `(inline / redirect)` |
| 13 | `/approvals` | admin | ADMIN, SUPER_ADMIN | `(inline / redirect)` |
| 14 | `/attendance` | portal | EMPLOYEE, INTERN, ADMIN, SUPER_ADMIN | `AttendanceClient` |
| 15 | `/audit` | admin | ADMIN, SUPER_ADMIN | `(inline / redirect)` |
| 16 | `/calendar` | portal | EMPLOYEE, INTERN, ADMIN, SUPER_ADMIN | `CalendarClient` |
| 17 | `/documents` | portal | EMPLOYEE, INTERN, ADMIN, SUPER_ADMIN | `DocumentsClient` |
| 18 | `/grievance` | portal | EMPLOYEE, INTERN, ADMIN, SUPER_ADMIN | `GrievanceClient` |
| 19 | `/leave` | portal | EMPLOYEE, INTERN, ADMIN, SUPER_ADMIN | `LeaveClient` |
| 20 | `/login` | auth | anonymous | `LoginClient` |
| 21 | `/notifications` | portal | EMPLOYEE, INTERN, ADMIN, SUPER_ADMIN | `NotificationsClient` |
| 22 | `/out` | portal | EMPLOYEE, INTERN, ADMIN, SUPER_ADMIN | `OutClient` |
| 23 | `/policies` | portal | EMPLOYEE, INTERN, ADMIN, SUPER_ADMIN | `PoliciesClient` |
| 24 | `/profile` | portal | EMPLOYEE, INTERN, ADMIN, SUPER_ADMIN | `ProfileClient` |
| 25 | `/reports` | admin | ADMIN, SUPER_ADMIN | `(inline / redirect)` |
| 26 | `/settings` | admin | ADMIN, SUPER_ADMIN | `(inline / redirect)` |
| 27 | `/team` | admin | ADMIN, SUPER_ADMIN | `(inline / redirect)` |
| 28 | `/wfh` | portal | EMPLOYEE, INTERN, ADMIN, SUPER_ADMIN | `WfhClient` |

**Total: 28 routes.**

## Notes on scope

- `admin/hr/[[...subTab]]` is one route but **ten tab experiences** (`HrOverviewTab`, `HrOnboardingTab`,
  `HrPeopleTab`, `HrAssetsTab`, `HrPoliciesTab`, `HrLearningTab`, `HrGrievancesTab`, `HrEncashmentsTab`,
  `HrOffboardingTab`, `HrSecurityTab`). Counted once above; treat as ten screens for design.
- `admin/team/[id]` is a per-person detail route.
- `/approvals`, `/team`, `/reports`, `/audit`, `/settings`, `/admin-attendance` are **legacy redirects**
  into the `admin/*` tree, not screens. They need no design work, only preserved redirect behaviour.
- Dialogs, drawers and conditional states are not routes and are not listed here; §12.17 requires them
  to be specified per screen.
