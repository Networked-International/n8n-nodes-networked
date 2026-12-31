import type {
	IDataObject,
	IHookFunctions,
	INodeType,
	INodeTypeDescription,
	IWebhookFunctions,
	IWebhookResponseData,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes } from 'n8n-workflow';
import { networkedRequest } from '../Networked/GenericFunctions';
import catalog from '../Networked/spec/events.json';
import { verifySignature } from './signature';

const WEBHOOKS = '/api/v1/admin/community/external-vendor/webhooks';

const groupLabel: Record<string, string> = Object.fromEntries(catalog.groups.map((g) => [g.key, g.label]));
// "Space created" already names its group; "Post created" gets one ("Feed: Post created").
const eventName = (e: { group: string; label: string }) => {
	const group = groupLabel[e.group] || e.group;
	return e.label.toLowerCase().startsWith(group.toLowerCase().replace(/s$/, '')) ? e.label : `${group}: ${e.label}`;
};
const eventOptions = catalog.events
	.map((e) => ({ name: eventName(e), value: e.name, description: e.description || undefined }))
	.sort((a, b) => a.name.localeCompare(b.name));

export class NetworkedTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Networked Trigger',
		name: 'networkedTrigger',
		icon: { light: 'file:../../icons/networked.svg', dark: 'file:../../icons/networked.dark.svg' },
		group: ['trigger'],
		version: [1],
		subtitle: '={{$parameter["events"].join(", ")}}',
		description: 'Starts the workflow when something happens in a Networked community',
		defaults: { name: 'Networked Trigger' },
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'networkedApi', required: true }],
		webhooks: [{ name: 'default', httpMethod: 'POST', responseMode: 'onReceived', path: 'webhook' }],
		properties: [
			{
				displayName: 'Events',
				name: 'events',
				type: 'multiOptions',
				required: true,
				default: [],
				options: eventOptions,
				description: 'The Networked events that start this workflow',
			},
		],
	};

	webhookMethods = {
		default: {
			async checkExists(this: IHookFunctions): Promise<boolean> {
				const data = this.getWorkflowStaticData('node');
				if (!data.webhookId) return false;
				try {
					await networkedRequest.call(this, 'GET', WEBHOOKS, { qs: { id: data.webhookId as string } });
					return true;
				} catch (error) {
					// Only a 404 means the endpoint was deleted in Networked; any other error keeps it.
					// The constructor hands back the same error when it already is a NodeApiError.
					if ((error as NodeApiError).httpCode !== '404') throw new NodeApiError(this.getNode(), error as JsonObject);
					delete data.webhookId;
					delete data.secret;
					return false;
				}
			},

			async create(this: IHookFunctions): Promise<boolean> {
				const url = this.getNodeWebhookUrl('default') as string;
				const workflow = this.getWorkflow();
				const events = this.getNodeParameter('events') as string[];
				const created = (await networkedRequest.call(this, 'POST', WEBHOOKS, {
					body: {
						name: `n8n · ${workflow.name || 'workflow'}`.slice(0, 100),
						url,
						subscribedEvents: events,
						// Only ids and names, never secrets: lets admins see which workflow owns the endpoint.
						sourceData: { workflowId: workflow.id ?? null, workflowName: workflow.name ?? null, instanceHost: new URL(url).host },
					},
				})) as { id: string; secret: string };
				const data = this.getWorkflowStaticData('node');
				data.webhookId = created.id;
				data.secret = created.secret;
				return true;
			},

			async delete(this: IHookFunctions): Promise<boolean> {
				const data = this.getWorkflowStaticData('node');
				if (data.webhookId) {
					try {
						await networkedRequest.call(this, 'DELETE', WEBHOOKS, { body: { id: data.webhookId as string } });
					} catch (error) {
						// Already gone in Networked: nothing left to clean up there.
						this.logger.debug(`Networked webhook ${String(data.webhookId)} not deleted: ${(error as Error).message}`);
					}
				}
				delete data.webhookId;
				delete data.secret;
				return true;
			},
		},
	};

	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		const req = this.getRequestObject() as unknown as { rawBody?: Buffer; body: IDataObject };
		const data = this.getWorkflowStaticData('node');
		const secret = data.secret as string | undefined;
		const raw = req.rawBody ? req.rawBody.toString('utf8') : JSON.stringify(req.body);
		const header = this.getHeaderData()['x-networked-signature'] as string | undefined;

		if (!secret || !verifySignature(header, raw, secret)) {
			this.getResponseObject().status(401).send('Invalid signature');
			return { noWebhookResponse: true };
		}

		const body = this.getBodyData();
		// A delivery seen before (a replay inside the signature window) must not run the workflow twice.
		if (typeof body.id === 'string') {
			const seen = (data.seenIds as string[] | undefined) ?? [];
			if (seen.includes(body.id)) {
				this.getResponseObject().status(200).send('Duplicate');
				return { noWebhookResponse: true };
			}
			data.seenIds = [...seen, body.id].slice(-100);
		}
		return {
			workflowData: [
				this.helpers.returnJsonArray({
					id: body.id,
					event: body.event,
					occurredAt: body.occurredAt,
					isTest: body.isTest ?? false,
					data: body.data,
				} as IDataObject),
			],
		};
	}
}
