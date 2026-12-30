import type { Buffer } from "node:buffer";

export const EXTENSION_SOURCE_DIR: string;
export const EXTENSION_VERSION: string;
export const EXTENSION_ZIP_FILENAME: string;
export const EXTENSION_ZIP_PUBLIC_PATH: string;
export const RELEASE_EXTENSION_FILES: readonly string[];

export interface ProfileSyncManifestSummary {
    name: string;
    short_name?: string;
    version: string;
    permissions: string[];
    host_permissions: string[];
}

export interface VerifiedProfileSyncDirResult {
    ok: boolean;
    errors: string[];
    manifest: ProfileSyncManifestSummary | null;
    files: Array<{ file: string; sha256: string; bytes: number }>;
}

export interface StagedProfileSyncDirResult {
    ok: true;
    errors: [];
    manifest: ProfileSyncManifestSummary;
    files: Array<{ file: string; sha256: string; bytes: number }>;
}

export interface VerifiedProfileSyncZipResult extends StagedProfileSyncDirResult {
    zipFile: string;
    publicPath: string;
    zipBytes: Buffer;
    zipSha256: string;
}

export function buildDeterministicZip(dir: string, relFiles: readonly string[]): Buffer;
export function listZipEntryNames(zipBuf: Buffer): string[];
export function buildVerifiedProfileSyncZip(sourceDir?: string): VerifiedProfileSyncZipResult;
export function verifyProfileSyncReleaseDir(dir: string, sourceDir?: string | null): VerifiedProfileSyncDirResult;
export function stageProfileSyncRelease(outDir: string, sourceDir?: string): StagedProfileSyncDirResult;
