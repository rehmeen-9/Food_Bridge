# FoodBridge: Test Plan and Test Cases

**Project:** FoodBridge, a web app where vendors post surplus food and recipients (orphanages, donation houses, charities) browse and claim it
**Stack:** Node.js + Express REST API, PostgreSQL, HTML/JS frontend
**Tested by:** Amna (authentication, accounts, profile, listing expiry). Teammates add their own modules in section 5.
**Repository folders:** `foodbridge-backend/` (API and `tests/`), `frontend/` (pages)

---

## 1. Test Plan

### 1.1 Purpose
Check that each user story meets its Trello acceptance criteria, and keep a repeatable set of tests so a change in one place does not silently break another.

### 1.2 Scope

**In scope**
- Database connection and constraints
- Server startup, `/health`, error handling
- Registration (with username), login by username, logout
- Authentication and role-based access control (vendor, recipient)
- Change password (logged in) and forgot/reset password (emailed 6-digit code)
- View and edit profile
- Auto-expiry of listings after the pickup window
- Browser checks of the pages for these features

**Out of scope for now**
- Real email delivery (the free hosting plan has no mail server; reset codes appear in the server log)
- Load and performance testing
- Automated browser (end-to-end) testing
- Modules owned by teammates, which are listed in section 5 for them to complete

### 1.3 Test approach

| Type | What it covers | Tool |
|---|---|---|
| Automated API tests | Every endpoint: valid input, invalid input, missing or bad tokens, wrong roles | Jest and Supertest |
| Database tests | Connection, constraints, hashed storage | Jest, psql |
| Manual UI tests | Pages in a real browser: forms, messages, redirects, links | Browser (Chrome) |
| Negative and security tests | Wrong passwords, weak passwords, tampered or expired tokens, role abuse, brute-force limits | Jest and Supertest |
| Regression | The whole automated suite is re-run before every merge to `main` | `npm test` |

### 1.4 Environment
- **Automated tests:** Node.js 20, a **local** PostgreSQL database, `.env` with a local `DATABASE_URL`. The tests create users with `@autotest.com` emails and delete them afterwards. They are never run against the deployed database.
- **Manual tests:** local backend and a local static server for the frontend, then repeated on the deployed site (Render backend, Vercel frontend, Neon database).

### 1.5 How to run

```bash
cd foodbridge-backend
sudo service postgresql start
npm install
npm test
```

### 1.6 Entry criteria
- Local database running with all `schema-*.sql` files applied
- `.env` set up with a local database
- Code merged with the latest `main`

### 1.7 Exit criteria
- All automated tests pass
- All manual UI cases are run and recorded
- Failed cases have a defect logged and are fixed or carried to the next sprint

### 1.8 Defect handling
Each defect is recorded in section 6 with an ID, description, and status. Fixes are committed on a feature branch, re-tested, and merged through a reviewed pull request.

---

## 2. Automated Test Cases

**Status key:** Pass = run and passed. Run = written, run `npm test` and record the result.

### 2.1 Server and database (`tests/auth.test.js`)

| ID | Description | Expected | Status |
|---|---|---|---|
| TC-SRV-01 | `GET /health` | 200, `{"status":"ok"}` | Pass |
| TC-SRV-02 | Unknown route | 404 | Pass |
| TC-SRV-03 | Malformed JSON body | 400, server keeps running | Pass |
| TC-DB-05 | Insert a user with an invalid role | Rejected by the CHECK constraint | Pass |
| TC-DB-06 | Database connection | `SELECT NOW()` returns a row | Pass |

### 2.2 Registration (`POST /api/auth/register`)

| ID | Description | Expected | Status |
|---|---|---|---|
| TC-REG-01 | Valid vendor registers | 201, token, role vendor, no `password_hash` returned | Pass |
| TC-REG-02 | Valid recipient registers | 201, role recipient | Pass |
| TC-REG-03 | Duplicate email | 409 | Pass |
| TC-REG-04 | Duplicate email in a different case | 409 | Pass |
| TC-REG-05 | Missing name, username, email, password or role | 400 each | Pass |
| TC-REG-06 | Invalid email format | 400 | Pass |
| TC-REG-07 | Weak passwords (too short, no upper case, no lower case, no number) | 400 each | Pass |
| TC-REG-08 | Roles `admin`, `hacker`, `donor` | 400 each | Pass |
| TC-REG-09 | Password stored as a bcrypt hash; email stored in lower case | Hash starts with `$2`, differs from the plain password | Pass |
| TC-REG-10 | Duplicate username with a different email | 409 | Pass |
| TC-REG-11 | Duplicate username in a different case | 409 | Pass |
| TC-REG-12 | Invalid usernames (too short, spaces, symbols, over 30 characters) | 400 each | Pass |

### 2.3 Login (`POST /api/auth/login`, by username)

| ID | Description | Expected | Status |
|---|---|---|---|
| TC-LOG-01 | Valid username and password | 200, token, user with id, name, username, email, role | Pass |
| TC-LOG-02 | Wrong password | 401 | Pass |
| TC-LOG-03 | Unknown username | 401 with the same message as a wrong password | Pass |
| TC-LOG-04 | Missing username or password | 400 | Pass |
| TC-LOG-05 | Username in a different case | 200 | Pass |
| TC-LOG-06 | Token contents | Contains `id`, `role`, `exp`; no email or password data | Pass |
| TC-LOG-07 | Email used in place of username | 401 | Pass |

### 2.4 Logout (`POST /api/auth/logout`)

| ID | Description | Expected | Status |
|---|---|---|---|
| TC-OUT-01 | Valid token | 200 | Pass |
| TC-OUT-02 | No token | 401 | Pass |
| TC-OUT-03 | Garbage token | 401 | Pass |
| TC-OUT-04 | Expired token | 401 | Pass |

### 2.5 Role-based access control (`authenticate`, `authorizeRoles`)

| ID | Description | Expected | Status |
|---|---|---|---|
| TC-RBAC-01 | No token on a vendor-only route | 401 | Pass |
| TC-RBAC-02 | Garbage token | 401 | Pass |
| TC-RBAC-03 | Token without the `Bearer` prefix | 401 | Pass |
| TC-RBAC-04 | Vendor token on a vendor-only route | 200 | Pass |
| TC-RBAC-05 | Recipient token on a vendor-only route | 403 | Pass |
| TC-RBAC-06 | Tampered token | 401 | Pass |
| TC-RBAC-07 | Expired token | 401 | Pass |
| TC-RBAC-08 | Vendor B edits or deletes Vendor A's listing | 403 | Run (listings test file still to be written) |
| TC-RBAC-09 | Recipient creates, edits or deletes a listing | 403 | Run (listings test file still to be written) |
| TC-RBAC-10 | Listing endpoints with no token | 401 | Run (listings test file still to be written) |

### 2.6 Change password (`tests/password.test.js`)

| ID | Description | Expected | Status |
|---|---|---|---|
| TC-CPW-01 | No token | 401 | Pass |
| TC-CPW-02 | Missing fields | 400 | Pass |
| TC-CPW-03 | Wrong current password | 400 | Pass |
| TC-CPW-04 | Confirmation does not match | 400 | Pass |
| TC-CPW-05 | Weak new password (4 variants) | 400 each | Pass |
| TC-CPW-06 | New password same as current | 400 | Pass |
| TC-CPW-07 | Valid change | 200, new token returned | Pass |
| TC-CPW-08 | Old token after the change; new token | Old 401, new 200 | Pass |
| TC-CPW-09 | Login with new and old password | New 200, old 401 | Pass |

### 2.7 Forgot and reset password (emailed code)

| ID | Description | Expected | Status |
|---|---|---|---|
| TC-FPW-01 | Registered and unregistered emails | Identical 200 response (no account enumeration) | Pass |
| TC-FPW-02 | Missing email | 400 | Pass |
| TC-FPW-03 | Code storage | Stored as a 64-character keyed hash, not plain text | Pass |
| TC-FPW-04 | Email content | 6-digit code, sent only for registered emails | Pass |
| TC-FPW-05 | Wrong code | 400 `RESET_CODE_INVALID` | Pass |
| TC-FPW-06 | Unknown email on reset | Same error as a wrong code | Pass |
| TC-FPW-07 | Expired code | 400 | Pass |
| TC-FPW-08 | Weak password, mismatch, non-numeric code | 400 each | Pass |
| TC-FPW-09 | Code locked after 5 wrong attempts | Even the correct code is then rejected | Pass |
| TC-FPW-10 | Valid code | 200, login works with the new password, "password changed" email sent | Pass |
| TC-FPW-11 | Reuse of the same code | 400 | Pass |
| TC-FPW-12 | Sessions open before the reset | 401 after the reset | Pass |

### 2.8 View and edit profile (`tests/profile.test.js`)

| ID | Description | Expected | Status |
|---|---|---|---|
| TC-PRF-01 | View profile without a token | 401 | Run |
| TC-PRF-02 | View own profile | 200; no password hash or token version | Run |
| TC-PRF-03 | Edit without a token | 401 | Run |
| TC-PRF-04 | Valid changes to name, phone, address | 200, new values returned | Run |
| TC-PRF-05 | View again after saving | Updated values shown | Run |
| TC-PRF-06 | Empty name | 400 | Run |
| TC-PRF-07 | Invalid usernames (4 variants) | 400 each | Run |
| TC-PRF-08 | Username used by another account (any case) | 409 | Run |
| TC-PRF-09 | Keep own username or change it to a free one | 200 | Run |
| TC-PRF-10 | Email, role, password or id sent in the request | Ignored, values unchanged | Run |
| TC-PRF-11 | Invalid phone | 400 | Run |
| TC-PRF-12 | Clear phone and address | 200, both null | Run |
| TC-PRF-13 | Request with nothing editable | 400 | Run |
| TC-PRF-14 | Editing one user does not alter another | Other profile unchanged | Run |
| TC-PRF-15 | Login with the new username and old password | 200 | Run |

### 2.9 Auto-expire listings (`tests/expiry.test.js`)

| ID | Description | Expected | Status |
|---|---|---|---|
| TC-EXP-01 | Available listing past its pickup end | Marked `expired` | Run |
| TC-EXP-02 | Listing still inside its pickup window | Stays `available` | Run |
| TC-EXP-03 | Claimed listing past its pickup end | Not expired automatically | Run |
| TC-EXP-04 | Recipient browse | Expired listings hidden, active ones shown | Run |
| TC-EXP-05 | Vendor My Listings | Expired listing still visible with status `expired` | Run |
| TC-EXP-06 | Expiry on request | Overdue listing is marked as soon as a request is made | Run |
| TC-EXP-07 | Claiming an expired listing | `can_claim` is false | Run |
| TC-EXP-08 | Editing an expired listing | 409 | Run |
| TC-EXP-09 | Vendor removes an expired listing | 200, listing gone from My Listings | Run |

---

## 3. Manual Test Cases: Infrastructure

| ID | Description | Steps | Expected | Status |
|---|---|---|---|---|
| TC-DB-01 | PostgreSQL service running | `sudo service postgresql status` | Service is online | Run |
| TC-DB-02 | Connect to the database | `psql <DATABASE_URL>` | Prompt appears | Run |
| TC-DB-03 | Wrong database password | Connect with a wrong password | Authentication fails | Run |
| TC-DB-04 | Table structure | `\d users` | Columns include username, token_version; email and username unique; role check lists vendor, recipient, admin | Run |
| TC-SRV-04 | Custom port | Set `PORT=5001`, restart, call `/health` | Responds on 5001 | Run |
| TC-SEC-01 | Secrets not tracked by Git | `git ls-files \| grep -E "^\.env$"` | No output | Run |
| TC-SEC-02 | Secrets not on GitHub | Check the repository file list | `.env` not visible | Run |
| TC-SEC-03 | Database down | Stop PostgreSQL, call login | 500, server keeps running | Run |

## 4. Manual Test Cases: User Interface

Run each on the local site first, then on the deployed site. Test as both a vendor and a recipient where it applies.

### 4.1 Authentication and password pages

| ID | Steps | Expected | Status |
|---|---|---|---|
| TC-UI-01 | Register as each role | Lands on the vendor homepage (My listings) or the recipient homepage (Browse) | Run |
| TC-UI-02 | Click Log out | Token cleared, redirected to the login page | Run |
| TC-UI-03 | Click "Forgot password?" on the login page | Opens the forgot-password page | Run |
| TC-UI-04 | Enter a registered email, then an unregistered one | Same message both times | Run |
| TC-UI-05 | Enter the emailed code on the reset page | Reset form accepts it | Run |
| TC-UI-06 | Enter mismatched or weak passwords | Error shown, nothing sent | Run |
| TC-UI-07 | Enter a valid new password | Success message, redirected to login | Run |
| TC-UI-08 | Reuse the same code | Invalid or expired message with an option to request a new code | Run |
| TC-UI-09 | Wrong current password on the change-password page | "Current password is incorrect" | Run |
| TC-UI-10 | Valid password change | Success message, stays logged in on this device | Run |
| TC-UI-11 | Log in on a second browser, then change the password in the first | Second browser is sent to login on its next action | Run |

### 4.2 Profile

| ID | Steps | Expected | Status |
|---|---|---|---|
| TC-UI-13 | Open Profile from the top bar | Name, username, email (read only), account type, phone, address shown | Run |
| TC-UI-14 | Change name, phone, address and save | Message appears at the top of the page; saved values stay in the fields | Run |
| TC-UI-15 | Refresh the page | New values still shown | Run |
| TC-UI-16 | Use a username that belongs to another account | "Username is already taken" | Run |
| TC-UI-20 | Open the profile page | "Discard changes" disabled; no Password tab in the top bar | Run |
| TC-UI-21 | Type in a field | "Discard changes" becomes active | Run |
| TC-UI-22 | Click "Discard changes" | Fields return to the saved values | Run |
| TC-UI-25 | Use "Change password" and "Back to profile" | Both links work | Run |
| TC-UI-26 | Use the back link | Goes to the correct homepage for the role | Run |
| TC-UI-19 | Open the profile page while logged out | Redirected to login | Run |

### 4.3 Browse filters and expiry

| ID | Steps | Expected | Status |
|---|---|---|---|
| TC-UI-28 | Look at the food type filter | Options match the types on the create-listing form | Run |
| TC-UI-29 | Select one or more food types | Only matching listings shown, with no page reload | Run |
| TC-UI-34 | Click Clear Filters | All listings shown again | Run |
| TC-UI-39 | Vendor opens My listings after a listing's pickup end has passed | Tag "Expired", no Edit button, View claims and Remove still available | Run |
| TC-UI-40 | Recipient opens Browse | Expired listing not shown | Run |
| TC-UI-41 | Recipient uses "Show nearest first" | Expired listing not shown | Run |
| TC-UI-43 | Listing ending in the future | Stays available and visible in Browse | Run |

---

## 5. Teammates' Modules (to be completed by their owners)

Each owner adds their test cases here in the same format (ID, description, expected result, status).

| Module | Owner | Test cases to cover |
|---|---|---|
| Create, edit, view and remove listings | [owner] | Validation, ownership rules, status changes |
| Nearby listings and saved location | [owner] | Distance calculation, missing coordinates |
| Image upload | [owner] | Allowed formats, size limit, wrong role |
| Claims and ratings | [owner] | Quantity limits, approve/reject/complete flow, one rating per claim, score 1 to 5 |
| Wireframes | [owner] | Review checklist against all screens |

---

## 6. Acceptance Criteria Coverage

| Story | Criterion | Test cases | Status |
|---|---|---|---|
| Registration | Password meets the security rules | TC-REG-07 | Pass |
| Registration | Duplicate email or username rejected | TC-REG-03, 04, 10, 11 | Pass |
| Registration | User lands on their own homepage | TC-UI-01 | Run |
| Login | Valid credentials return a token; bad ones give a clear error | TC-LOG-01 to 07 | Pass |
| Logout | Session removed or invalidated | TC-OUT-01 to 04 | Pass |
| Logout | Redirected to a public page | TC-UI-02 | Run |
| RBAC | Wrong role gets 403 | TC-RBAC-05, 09 | Pass (middleware); listings Run |
| RBAC | Missing or expired token gets 401 | TC-RBAC-01, 02, 07 | Pass |
| RBAC | Only the owning vendor can edit or remove a listing | TC-RBAC-08 | Run |
| Change password | Current password required; wrong one fails | TC-CPW-03 | Pass |
| Change password | Strength rules; must differ; confirmation matches | TC-CPW-04 to 06 | Pass |
| Change password | Other sessions invalidated | TC-CPW-08 | Pass |
| Forgot password | Same response for any email | TC-FPW-01 | Pass |
| Forgot password | Code single-use and expiring | TC-FPW-07, 11 | Pass |
| Forgot password | Invalid or expired code gives a clear error and a way to request a new one | TC-FPW-05, TC-UI-08 | Pass / Run |
| Profile | View, edit permitted fields, see saved changes | TC-PRF-02, 04, 05 | Run |
| Auto-expire | Marked expired, hidden from browse, visible to vendor | TC-EXP-01, 04, 05 | Run |
| Filter by food type | Options match the create form; no reload; clear filters | TC-UI-28, 29, 34 | Run |

---

## 7. Results Summary

Fill the **Run** counts in from the output of `npm test` and from the manual cases you executed.

| Category | Total | Pass | Fail | Not yet run |
|---|---|---|---|---|
| Automated: auth, registration, login, logout, RBAC (`auth.test.js`) | 47 | 47 | 0 | 0 |
| Automated: change and reset password (`password.test.js`) | 24 | 24 | 0 | 0 |
| Automated: profile (`profile.test.js`) | 18 | [fill] | [fill] | [fill] |
| Automated: expiry (`expiry.test.js`) | 9 | [fill] | [fill] | [fill] |
| Manual: infrastructure | 8 | [fill] | [fill] | [fill] |
| Manual: user interface | 28 | [fill] | [fill] | [fill] |

*The totals count each parameterised case separately (for example the four weak passwords in TC-REG-07). Always use the number Jest prints.*

## 8. Defects

| ID | Description | Found in | Status |
|---|---|---|---|
| BUG-01 | CI workflow pointed at the wrong folder, used Prisma and expected a frontend lockfile | CI (`ci.yml`) | Fixed |
| BUG-02 | `schema.sql` role constraint still listed old role names | Database | Fixed |
| BUG-03 | Files with a `(1)` suffix broke imports | Listings files | Fixed |
| BUG-04 | Server crashed at startup: `authorizeRole` misspelled, and a duplicate delete route used an undefined controller | `listings.routes.js` | Fixed |
| BUG-05 | Reset failed with a missing `token_version` column because the SQL file had not been run on the database | Database | Fixed |
| BUG-06 | Password tests failed after login changed to username because the test setup had no username | Tests | Fixed |
| BUG-07 | `removeListing` in two controllers queries a table called `listings`; the table is `food_listings` | Listings controllers | Open (unused code, to be deleted) |

## 9. Known Limitations
- Reset emails are not sent on the free hosting plan, so codes appear in the server log. Mail setup is planned for a later sprint.
- Automated tests run only against a local database.
