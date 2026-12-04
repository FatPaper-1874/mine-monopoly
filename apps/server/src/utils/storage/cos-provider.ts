import COS, { CosError } from "cos-nodejs-sdk-v5";
import { env } from "@mine-monopoly/env";
import type { StorageProvider, UploadInput, UploadResult } from "./types.js";

function promisify<T>(fn: (cb: (err: CosError, data: T) => void) => void): Promise<T> {
	return new Promise((resolve, reject) => {
		fn((err, data) => (err ? reject(err) : resolve(data)));
	});
}

export class CosStorageProvider implements StorageProvider {
	readonly name = "cos";
	private client: COS;
	private bucket: string;
	private region: string;

	constructor() {
		this.bucket = env("TC_BUCKET_NAME", "");
		this.region = env("TC_REGION", "");
		this.client = new COS({
			SecretId: env("TC_ID", ""),
			SecretKey: env("TC_KEY", ""),
			Timeout: Number(env("COS_TIMEOUT", "300000")),
		});
	}

	async upload(input: UploadInput): Promise<UploadResult> {
		const key = `${input.targetPath}/${input.name}`;
		const data = await promisify<{ Location: string }>((cb) =>
			this.client.uploadFile(
				{
					Bucket: this.bucket,
					Region: this.region,
					Key: key,
					FilePath: input.filePath,
					SliceSize: 1024 * 1024 * 5,
				},
				cb,
			),
		);
		const location = data.Location.startsWith("http") ? data.Location : `https://${data.Location}`;
		return location;
	}

	async uploadMany(inputs: UploadInput[]): Promise<UploadResult[]> {
		const data = await promisify<{ files: { data?: { Location?: string }; error?: { code?: string; message?: string } }[] }>((cb) =>
			this.client.uploadFiles(
				{
					files: inputs.map((i) => ({
						Bucket: this.bucket,
						Region: this.region,
						Key: `${i.targetPath}/${i.name}`,
						FilePath: i.filePath,
					})),
					SliceSize: 1024 * 1024 * 5,
				},
				cb,
			),
		);
		const failed = data.files.find((f) => f.error || !f.data?.Location);
		if (failed) {
			const detail = failed.error?.message || failed.error?.code || "未知 COS 文件上传错误";
			throw new Error(`COS 文件上传失败: ${detail}`);
		}
		return data.files.map((f) => {
			const location = f.data!.Location!;
			return location.startsWith("http") ? location : `https://${location}`;
		});
	}

	async delete(keys: string[]): Promise<void> {
		if (keys.length === 0) return;
		await promisify((cb) =>
			this.client.deleteMultipleObject(
				{
					Bucket: this.bucket,
					Region: this.region,
					Objects: keys.map((k) => ({ Key: k })),
				},
				cb,
			),
		);
	}
}
