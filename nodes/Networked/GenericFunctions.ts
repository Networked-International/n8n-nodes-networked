import type {
	IDataObject,
	IExecuteFunctions,
	IHookFunctions,
	IHttpRequestMethods,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError } from 'n8n-workflow';

type Context = IExecuteFunctions | IHookFunctions;

const PRODUCTION_URL = 'https://backend.networked.co';

interface NetworkedResponse {
	data?: unknown;
	message?: string;
	code?: number | string;
}

/** Calls Networked with the admin's key; answers the unwrapped `data`, or throws our own message. */
export async function networkedRequest(
	this: Context,
	method: IHttpRequestMethods,
	path: string,
	options: { qs?: IDataObject; body?: IDataObject; headers?: IDataObject } = {},
	itemIndex?: number,
): Promise<unknown> {
	const { baseUrl } = await this.getCredentials<{ baseUrl: string }>('networkedApi');
	const response = (await this.helpers.httpRequestWithAuthentication.call(this, 'networkedApi', {
		method,
		url: `${baseUrl || PRODUCTION_URL}${path}`,
		qs: options.qs,
		headers: options.headers as Record<string, string> | undefined,
		...(method === 'GET' ? {} : { body: options.body ?? {} }),
		json: true,
		returnFullResponse: true,
		ignoreHttpStatusErrors: true,
	})) as { statusCode: number; body: NetworkedResponse | string };

	const body = (typeof response.body === 'object' && response.body) || {};
	if (response.statusCode >= 400) {
		const message = body.message || `Networked returned HTTP ${response.statusCode}`;
		throw new NodeApiError(this.getNode(), body as JsonObject, {
			message,
			httpCode: String(response.statusCode),
			description: hint(response.statusCode),
			itemIndex,
		});
	}
	return body.data;
}

const hint = (status: number) =>
	({
		401: 'Check the API key in the Networked credential.',
		402: 'This community needs a plan or tokens for this call.',
		403: 'The API key lacks the scope or privilege this operation needs.',
		404: 'Nothing was found for the given ID.',
		429: 'Too many requests. Wait a minute and try again.',
	})[status];
