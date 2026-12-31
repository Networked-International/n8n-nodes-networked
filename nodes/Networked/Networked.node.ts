import type {
	IDataObject,
	IExecuteFunctions,
	IHttpRequestMethods,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';
import { networkedRequest } from './GenericFunctions';
import { OPERATIONS, properties } from './spec';
import type { Field } from './spec';

// Programmatic style: the operations are generated from one spec, and each needs path, query,
// header and body values sorted from the same field list, which declarative routing can't express per field.

const LIST_FIELDS = ['content', 'contents', 'items', 'users', 'list', 'results', 'events'];

const parseJson = (node: IExecuteFunctions, value: unknown, name: string, itemIndex: number) => {
	if (typeof value !== 'string') return value;
	try {
		return JSON.parse(value);
	} catch {
		throw new NodeOperationError(node.getNode(), `"${name}" is not valid JSON`, { itemIndex });
	}
};

/** One API answer -> n8n items: a list becomes one item per entry. */
const toItems = (data: unknown, itemIndex: number): INodeExecutionData[] => {
	const wrap = (x: unknown): INodeExecutionData => ({
		json: x && typeof x === 'object' && !Array.isArray(x) ? (x as IDataObject) : { value: x as IDataObject[keyof IDataObject] },
		pairedItem: { item: itemIndex },
	});
	if (data === null || data === undefined) return [{ json: { success: true }, pairedItem: { item: itemIndex } }];
	if (Array.isArray(data)) return data.map(wrap);
	if (typeof data === 'object') {
		const list = LIST_FIELDS.map((k) => (data as IDataObject)[k]).find(Array.isArray);
		if (list) return (list as unknown[]).map(wrap);
	}
	return [wrap(data)];
};

export class Networked implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Networked',
		name: 'networked',
		icon: { light: 'file:../../icons/networked.svg', dark: 'file:../../icons/networked.dark.svg' },
		group: ['output'],
		version: [1],
		// The operation value is a stable route key, not a label, so the subtitle names only the resource.
		subtitle: '={{$parameter["resource"]}}',
		description: 'Manage members, posts, spaces, events and more in a Networked community',
		defaults: { name: 'Networked' },
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		usableAsTool: true,
		credentials: [{ name: 'networkedApi', required: true }],
		properties,
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		for (let i = 0; i < items.length; i++) {
			try {
				const resource = this.getNodeParameter('resource', i) as string;
				const operation = this.getNodeParameter('operation', i) as string;
				const op = OPERATIONS.find((o) => o.resource === resource && o.value === operation);
				if (!op) throw new NodeOperationError(this.getNode(), `Unknown operation: ${operation}`, { itemIndex: i });

				const additional = this.getNodeParameter('additionalFields', i, {}) as IDataObject;
				const read = (f: Field) => (f.required ? this.getNodeParameter(f.param, i) : additional[f.param]);

				let path = op.path;
				const qs: IDataObject = {};
				const headers: IDataObject = {};
				const body: IDataObject = {};
				for (const f of op.fields) {
					let value = read(f);
					if (value === undefined || value === null || value === '') continue;
					if (f.kind === 'json') value = parseJson(this, value, f.name, i);
					if (f.where === 'path') {
						const segment = String(value);
						if (segment === '.' || segment === '..') {
							throw new NodeOperationError(this.getNode(), `"${f.name}" is not a valid ID`, { itemIndex: i });
						}
						path = path.replace(`{${f.name}}`, encodeURIComponent(segment));
					}
					else if (f.where === 'query') qs[f.name] = value as IDataObject[keyof IDataObject];
					else if (f.where === 'header') headers[f.name] = String(value);
					else body[f.name] = value as IDataObject[keyof IDataObject];
				}

				const data = await networkedRequest.call(this, op.method as IHttpRequestMethods, path, { qs, headers, body }, i);
				returnData.push(...toItems(data, i));
			} catch (error) {
				if (this.continueOnFail()) {
					returnData.push({ json: { error: (error as Error).message }, pairedItem: { item: i } });
					continue;
				}
				// Both constructors hand back an error that is already of their kind.
				if (error instanceof NodeOperationError) throw new NodeOperationError(this.getNode(), error, { itemIndex: i });
				throw new NodeApiError(this.getNode(), error as JsonObject, { itemIndex: i });
			}
		}

		return [returnData];
	}
}
