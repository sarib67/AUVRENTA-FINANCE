export interface DedicatedMapsKeyResolution {
  apiKey: string;
  isConfigured: boolean;
  sharedKeyRejected: boolean;
}

export function resolveDedicatedMapsApiKey(
  rawMapsKey: string | undefined,
  rawFirebaseKey?: string | undefined
): DedicatedMapsKeyResolution {
  const candidate = (rawMapsKey || '').trim();
  if (!candidate) {
    return { apiKey: '', isConfigured: false, sharedKeyRejected: false };
  }

  const fbKeyFromEnv =
    typeof rawFirebaseKey === 'string'
      ? rawFirebaseKey.trim()
      : (((import.meta.env as Record<string, unknown> | undefined)?.VITE_FIREBASE_API_KEY as
          | string
          | undefined) || '').trim();

  if (fbKeyFromEnv && fbKeyFromEnv === candidate) {
    return { apiKey: '', isConfigured: false, sharedKeyRejected: true };
  }

  return { apiKey: candidate, isConfigured: true, sharedKeyRejected: false };
}
