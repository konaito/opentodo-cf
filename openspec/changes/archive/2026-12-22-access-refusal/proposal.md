## Why

A person whose address Access lets through but the server does not allow sees a sign-in button that returns to the same screen, without a reason or a way to use another address. See [konaito/opentodo-cf#8](https://github.com/konaito/opentodo-cf/issues/8).

## What changes

- The status names the refused address and the address that ends the Access session.
- The sign-in screen shows both, and reaches the Access login through the server instead of the stored page.
- Signing out ends the Access session on the app's host too. It stayed signed in there before.
- A device without an account and without an Access session gets the way to the login instead of "can't reach the server".

## Scope

- In: the Workers edition and its sign-in screen.
- Out: an expired session while the app stays open offline.
