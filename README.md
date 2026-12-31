# n8n-nodes-networked

Official [Networked](https://networked.co) nodes for [n8n](https://n8n.io). Start workflows when something happens in your
Networked community, and manage members, posts, spaces, events and more from any workflow.

- **Networked Trigger**: pick one or more community events (a member joined, a post was created, an offer was bought, ...).
  Activating the workflow registers a webhook in Networked; deactivating it removes the webhook. Every delivery is signature-checked.
- **Networked**: pick a resource (Post, Spaces, Events, Offers, ...) and an operation. Each operation calls the Networked public API.

## Installation

Follow the [community nodes installation guide](https://docs.n8n.io/integrations/community-nodes/installation/) and install
`n8n-nodes-networked`.

## Credentials

1. In Networked, open **Admin Pages > API > API keys** and create a key. Use the **write** scope for most operations;
   some operations need the **admin** or **payments** scope (the operation description says so).
2. In n8n, create a **Networked API** credential and paste the key.

The credential test shows your community when the key works. Only community admins can create API keys.

## Using the trigger

n8n must be reachable from the internet for Networked to deliver events (n8n Cloud always is). Networked does not deliver to
private or local addresses.

Each delivered item looks like this:

```json
{ "id": "evt_...", "event": "post.created", "occurredAt": "2026-12-30T10:00:00.000Z", "isTest": false, "data": { "...": "..." } }
```

## Acting as a member or in a space

Most operations accept two optional fields under **Additional Fields**:

- **Act as Member ID**: run the call as that member instead of the owner of the API key.
- **Space ID**: run the call inside one space instead of the main community.

## Security notes

- Give each workflow a key with the lowest scope it needs. This matters most when an AI agent uses the node as a tool:
  an agent can be steered by text it reads, and **Act as Member ID** lets a key act as any member.
- When you activate a workflow that uses the trigger, n8n sends Networked the workflow's name and ID and the n8n host name,
  so community admins can see which workflow owns each webhook.
- The webhook signing secret is kept in the workflow's data in your n8n database. Protect database backups and exported
  workflows accordingly.

## Compatibility

Built and tested against n8n 3.7.

## Development

```bash
npm install
npm test            # build + unit tests
npm run lint
```

Releases run only from GitHub (**Actions > Publish > Run workflow** on `master`), never from a laptop.
npm gets a provenance statement.

## License

[MIT](LICENSE.md)
