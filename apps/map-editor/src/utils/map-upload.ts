import { env } from "@mine-monopoly/env";
import type { ApiResponse, GameMapChangelogEntry } from "@mine-monopoly/types";

const getApiBaseUrl = () => {
	const protocol = env("PROTOCOL");
	const domain = env("MONOPOLY_DOMAIN");
	const port = env<number>("SERVER_PORT");
	const prefix = env("API_BASE_PREFIX", "");
	return prefix ? `${protocol}://${domain}${prefix}` : `${protocol}://${domain}:${port}`;
};

export const DEFAULT_MAP_UPLOAD_SIZE_LIMIT_MB = 50;

export const DEFAULT_MAP_UPLOAD_DAILY_LIMIT = 3;

function parseApiResponse<T>(text: string, status: number): T {
	let json: ApiResponse<T>;
	try {
		const parsed: unknown = JSON.parse(text);
		if (!parsed || typeof parsed !== "object" || !("status" in parsed) || typeof parsed.status !== "number") {
			throw new Error("无效的接口响应");
		}
		json = parsed as ApiResponse<T>;
	} catch {
		const message = status === 408 || status === 504
			? "请求超时，请先刷新审核状态确认是否提交成功，再决定是否重试"
			: status === 413
				? "上传请求超过服务器大小限制"
				: `服务器返回了非预期响应（HTTP ${status}），请稍后重试`;
		throw Object.assign(new Error(message), { status });
	}
	if (status < 200 || status >= 300 || json.status !== 200) {
		const message = status === 408 || status === 504
			? "请求超时，请先刷新审核状态确认是否提交成功，再决定是否重试"
			: json.msg || "请求失败";
		throw Object.assign(new Error(message), { status, data: json.data });
	}
	return json.data;
}

async function parseResponse<T>(response: Response): Promise<T> {
	return parseApiResponse<T>(await response.text(), response.status);
}

export async function getMapKeyInfo(apiKey: string) {
	const response = await fetch(`${getApiBaseUrl()}/game-map/key/info`, {
		headers: { "X-Api-Key": apiKey },
	});
	return parseResponse<{ username: string; quota: number | null; used: number; uploadSizeLimit: number | null; dailyUploadLimit: number | null; todayUploaded: number }>(response);
}

export async function getUploadedMapStatus(apiKey: string, mapId: string) {
	const response = await fetch(`${getApiBaseUrl()}/game-map/status?mapId=${encodeURIComponent(mapId)}`, {
		headers: { "X-Api-Key": apiKey },
	});
	return parseResponse<{ status: string; rejectReason: string | null; version: number; changelog: GameMapChangelogEntry[] }>(response);
}

export function uploadUserMap(
	apiKey: string,
	formData: FormData,
	onProgress?: (percent: number) => void,
) {
	return new Promise<{ serverMapId: string }>((resolve, reject) => {
		const xhr = new XMLHttpRequest();
		xhr.open("POST", `${getApiBaseUrl()}/game-map/key/upload`);
		xhr.setRequestHeader("X-Api-Key", apiKey);
		xhr.upload.onprogress = (event) => {
			if (event.lengthComputable) onProgress?.(Math.round((event.loaded / event.total) * 100));
		};
		xhr.onload = () => {
			try {
				resolve(parseApiResponse<{ serverMapId: string }>(xhr.responseText, xhr.status));
			} catch (e) {
				reject(e);
			}
		};
		xhr.onerror = () => reject(new Error("网络错误，上传失败"));
		xhr.send(formData);
	});
}

export async function sha256Hex(data: Uint8Array) {
	const hashBuffer = await crypto.subtle.digest("SHA-256", data as BufferSource);
	return Array.from(new Uint8Array(hashBuffer)).map((b) => b.toString(16).padStart(2, "0")).join("");
}