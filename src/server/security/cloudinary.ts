import { createHash } from 'node:crypto';

export interface CloudinaryConfig {
  configured: boolean;
  cloudName: string | null;
  apiKey: string | null;
  apiSecret: string | null;
}

export function getCloudinaryConfig(
  rawEnv: Record<string, string | undefined> = process.env,
): CloudinaryConfig {
  const cloudName = rawEnv.CLOUDINARY_CLOUD_NAME?.trim() || '';
  const apiKey = rawEnv.CLOUDINARY_API_KEY?.trim() || '';
  const apiSecret = rawEnv.CLOUDINARY_API_SECRET?.trim() || '';

  if (!cloudName || !apiKey || !apiSecret) {
    return {
      configured: false,
      cloudName: null,
      apiKey: null,
      apiSecret: null,
    };
  }

  return {
    configured: true,
    cloudName,
    apiKey,
    apiSecret,
  };
}

export function buildCloudinarySignature(
  params: Record<string, string | number>,
  apiSecret: string,
): string {
  const serialized = Object.keys(params)
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join('&');

  return createHash('sha1').update(`${serialized}${apiSecret}`).digest('hex');
}
