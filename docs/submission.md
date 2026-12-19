# Blanket Run

**Innov8ors · Piyush and Satyapal · WeMakeDevs Winter Hacks**

A collection point has ten blankets. A shelter needs ten. A coordinator sends the pickup to a volunteer chat, and two people head out. Meanwhile, the same blankets still look available to the next coordinator.

Blanket Run gives the drive one pickup record. Creating it reserves stock and shelter demand immediately. Volunteers see directions and can claim a whole pickup. If two people try at once, the winner gets the delivery controls and the other sees a refreshed list. A volunteer can hand the task back without undoing its reservations.

The TypeScript handler uses conditional DynamoDB writes to choose one owner. A transaction records the delivery, reduces stock and updates shelter demand together. A repeated delivery from the same claim returns its receipt without counting twice.

We tested the handler with DynamoDB Local. All 20 two-volunteer claim races produced one winner, and all 20 duplicate-delivery races counted once. In one separate two-session Chrome check, Arjun won the claim and Maya saw the conflict. The coordinator's board showed zero on hand, zero available, zero still needed and zero assigned after delivery.

The AWS SAM build packages an ARM64 Node.js Lambda for API Gateway, Cognito and DynamoDB. The React frontend is configured for Amplify Hosting. Hosted verification is pending. We used OpenAI Codex for coding and tests and worked from Kiro specifications. [Dependencies and local verification](../README.md) are documented with the project.

## Recording plan for the hosted build

| Time | Evidence |
| --- | --- |
| 0:00–0:30 | Show College Gate, Shelter A and a 10-blanket pickup. Highlight zero available and ten assigned |
| 0:30–1:10 | Show two independent signed-in profiles claiming the same pickup. Keep the conflict and winning controls visible |
| 1:10–1:40 | Deliver as the winner, show the receipt, then reload |
| 1:40–2:05 | Refresh the coordinator board and show the four zero counts |
| 2:05–2:40 | Show the matching AWS change in DynamoDB or a redacted CloudWatch record, plus measured trial counts. Hide account identifiers and credentials |

The local rehearsal uses screenshots. Replace it with a hosted recording that shows AWS in use. Per the [official rules](https://www.wemakedevs.org/aws/winter/rules), keep the video under three minutes, publish it on YouTube as unlisted or public, check it while signed out and submit the public repository, video and write-up once as a team. Check the [event page](https://www.wemakedevs.org/aws/winter) for the deadline.
