# cloudflare-access-sign-in Specification

## Purpose
Defines what the Workers edition shows when Cloudflare Access let a person through but the server does not allow their address, and how the app reaches the Access login.

## Requirements

### Requirement: A refused address is named
When Cloudflare Access let an email address through that the server does not allow, `GET /api/v1/auth/status` SHALL answer with `accessRefused`: the address and the sign-out address. The address SHALL come only from a token whose signature, issuer and audience were verified. No user SHALL be created, and every other route SHALL answer as it does without a session.

#### Scenario: Refused address
- **WHEN** Access signs in old@example.com and only owner@example.com is allowed
- **THEN** the sign-in screen says that old@example.com is not allowed, no user exists for it, and `GET /api/v1/me` answers 401

#### Scenario: Unverified token
- **WHEN** the token is missing, forged or a service token
- **THEN** the status has no `accessRefused`

### Requirement: Sign in with another address
The refused screen SHALL offer signing in with another email as its one action. It SHALL sign out of Access and SHALL not clear the data on this device.

#### Scenario: Another address
- **WHEN** a refused person chooses to sign in with another email
- **THEN** both Access cookies are cleared and the browser arrives at `/api/v1/auth/continue`, which Access answers with its login

### Requirement: Signing out ends both Access sessions
Every sign-out SHALL open the Access sign-out of the app's host first, then the one of the team's host, then `/api/v1/auth/continue`, because each clears only its own host's cookie. This holds for the refused screen, `POST /api/v1/auth/logout` and `POST /api/v1/me/sign-out-everywhere`.

#### Scenario: Sign out in Settings
- **WHEN** a signed-in person signs out
- **THEN** the redirect is the sign-out on the app's host, and its return address is the team's sign-out

### Requirement: The way to the login passes the service worker
Every action that leads to the Access login SHALL go through `GET /api/v1/auth/continue`, which the service worker leaves to the server. That route SHALL redirect to `/` only, whatever the request contains. A device that holds no account SHALL show the way to the login when the login wall redirects the status request, and Retry when the server cannot be reached.

#### Scenario: Continue with the app shell stored
- **WHEN** the service worker controls the page, the Access session has ended and the person chooses to continue
- **THEN** the browser reaches the Access login instead of the stored page

#### Scenario: Return address in the query
- **WHEN** `/api/v1/auth/continue?returnTo=https://evil.example` is opened
- **THEN** it redirects to `/`

#### Scenario: First sign-in with the page stored
- **WHEN** the service worker answers with the stored page, no account is on the device and Access has no session
- **THEN** the sign-in screen with the button to the login shows instead of the message that the server cannot be reached
