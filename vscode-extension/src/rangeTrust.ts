import { createHash } from "node:crypto";

// Reviewed M18 handoff at 386e411. Pin the ordered source pair to each
// report's exact bytes. Never consult a checksum file next to a user's JSON.
const forward = [
  "09546177124d16c4846053d522efb61dc615d32c57bab48839d9a5d0e9b0d651",
  "3f48d01965d01992d5e67915b47168f6e4d44f00593acedf3bca8af79004d3d6",
] as const;
const ports = [
  "a84884adaa858c6e6dd7aa735551f60d06541b4c28156d2fcc657cec13c2ed6f",
  "f68aeff2d0d05849cd9c7d66ff4ba41a28f9a4493559f7c1073b6ec25f68bd13",
] as const;
const ssh = [
  "1dff22f79fce0f92c7b77ecd6930de95a3524f1aba0cddb1312f5a486fc7577e",
  "264f2c1b10ff3b37930167a47a0f4dc0d4324c4fbc524512d2b69f7a66c980f1",
] as const;
const examples = new Map<string, readonly [string, string]>([
  ["cff1a94e5ef7f43c52a1fb23f50b86dbe6550db670479f47ea3758cd423a8b62", forward], // 01
  ["7040b796072c41bee124b7a7dfc496df7083e6ab8c527dd7fee2d2fa462b36e5", forward], // 02
  ["23748f1dbce041c3e4ad63c19400b84753355dbfcb0258ed0cee6bd0ada1e3c9", forward], // 03
  ["3c165deea70870b2da476d08abf03b4a7efec93588ddea39fefe6e87c4a605dc", forward], // 04
  ["3de7f3a055d41eeca28df3e8afaa16f54df5b1eb2b4ec9e06d94ed57839bcd86", forward], // 05
  ["6bbf106eab4af3c455f2908d9a71ae2182d45c865ee162908031b39c4910abf2", forward], // 06
  ["8c4ffd75afc6bb27e85abbe029966420efdedadd013b2853e7ef67fa3928f6b6", ports], // 07
  ["a1932b85a7ffa5072f9dd27aabe2a45fbe4e34aa981b023800f67b6d44014a13", ports], // 08
  ["9349be5dcbf2ded2d026f204eb4c0963aaf60c2bde49c6c425a88940cf4a3877", ports], // 09
  ["fb022e419cfc46bde809a73857ca988147d211cec6059807fa189a1e0a8c06e6", ssh], // 10
  ["b0d0a8c2be6388a7b728fda0f4085028cf7af8f0790ab0db40b02e8a592f3ca6", forward], // 11
]);

const validSHA = (value: string) => typeof value === "string" && /^[0-9a-f]{64}$/.test(value);

export function knownReport(reportSHA: string): boolean {
  return examples.has(reportSHA);
}

export function bindingDigest(reportSHA: string, leftSHA: string, rightSHA: string): string {
  if (![reportSHA, leftSHA, rightSHA].every(validSHA)) throw new Error("文件摘要格式不正确");
  const input = ["moon-fwcheck-range/v1", reportSHA, leftSHA, rightSHA, ""].join("\n");
  return createHash("sha256").update(input, "ascii").digest("hex");
}

// For other reports the caller must obtain the expected digest separately
// from a trusted producer. Matching bytes alone cannot establish provenance.
export function verifyBinding(reportSHA: string, leftSHA: string, rightSHA: string, trusted?: string): boolean {
  const pinned = examples.get(reportSHA);
  if (pinned) return pinned[0] === leftSHA && pinned[1] === rightSHA;
  return typeof trusted === "string" && /^[0-9a-fA-F]{64}$/.test(trusted) &&
    [reportSHA, leftSHA, rightSHA].every(validSHA) &&
    bindingDigest(reportSHA, leftSHA, rightSHA) === trusted.toLowerCase();
}

// A public consistency check, never proof of origin. The ordered binding
// stays local. Hash it in a separate domain with the *exact* matrix point.
export function pointCode(binding: string, index: number, row: number, column: number): string {
  if (!validSHA(binding) || !Number.isSafeInteger(index) || index < 0 || index >= 260 ||
      ![row, column].every(n => Number.isSafeInteger(n) && n >= 0 && n < 16)) {
    throw new Error("定位码坐标或文件摘要无效");
  }
  const header = `FWP1.${index}.${row}.${column}`;
  const tag = createHash("sha256").update(`${header}\n${binding}\n`, "ascii").digest("base64url");
  return header + "." + tag;
}

export function parsePointCode(text: string) {
  if (typeof text !== "string" || text.length > 60) return;
  const match = /^FWP1\.(0|[1-9]\d{0,2})\.(0|[1-9]\d?)\.(0|[1-9]\d?)\.[A-Za-z0-9_-]{43}$/.exec(text);
  if (!match) return;
  const [index, row, column] = [Number(match[1]), Number(match[2]), Number(match[3])];
  if (index < 260 && row < 16 && column < 16) return { index, row, column };
}
