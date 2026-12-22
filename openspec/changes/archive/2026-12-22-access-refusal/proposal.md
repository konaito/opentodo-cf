## Why

A person whose address Access lets through but the server does not allow sees a sign-in button that returns to the same screen, without a reason or a way to use another address. See [konaito/opentodo-cf#8](https://github.com/konaito/opentodo-cf/issues/8).

## What changes

- The status names the refused address and the address that ends the Access session.
- The sign-in screen shows both, and reaches the Access login through the server instead of the stored page.

## Scope

- In: the Workers edition and its sign-in screen.
- Out: the sign-out of a signed-in person, and an expired session while the app stays open offline.
