## MODIFIED Requirements

### Requirement: Failures that can be retried later
A failure whose `retryAt` is in the future SHALL be under In the background with that time. When the time passes it SHALL be under Decide, also while the page stays open and observation can't be read. The error text SHALL not decide this. The wording SHALL say from when the failure can be retried, never that it will be, because nothing retries it by itself. Once the time has passed, its row and its panel SHALL say that it can be retried now.

#### Scenario: The time passes
- **WHEN** a failure with `retryAt` in one minute is listed and the page stays open for two
- **THEN** the item moves from In the background to Decide without another answer from observation, and its row says that it can be retried now

#### Scenario: No time to retry
- **WHEN** a failure without `retryAt` is listed
- **THEN** its row says that it failed, and nothing about retrying
