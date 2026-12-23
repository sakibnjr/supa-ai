import fs from "node:fs";

export interface PatchBlock {
  search: string;
  replace: string;
}

export interface PatchResult {
  ok: boolean;
  appliedBlocks: number;
  totalBlocks: number;
  newContent?: string;
  error?: string;
  diff?: string;
}

/**
 * Parse a patch string with SEARCH/REPLACE blocks:
 *
 * <<<<<<< SEARCH
 * old code
 * =======
 * new code
 * >>>>>>> REPLACE
 */
export function parsePatchBlocks(patchText: string): PatchBlock[] {
  const blocks: PatchBlock[] = [];
  const lines = patchText.split(/\r?\n/);
  let i = 0;

  while (i < lines.length) {
    if (lines[i].trim() === "<<<<<<< SEARCH") {
      const searchLines: string[] = [];
      i++;
      while (i < lines.length && lines[i].trim() !== "=======") {
        searchLines.push(lines[i]);
        i++;
      }
      if (i >= lines.length) break; // malformed
      i++; // skip =======
      const replaceLines: string[] = [];
      while (i < lines.length && lines[i].trim() !== ">>>>>>> REPLACE") {
        replaceLines.push(lines[i]);
        i++;
      }
      if (i >= lines.length) break; // malformed
      i++; // skip >>>>>>> REPLACE
      blocks.push({
        search: searchLines.join("\n"),
        replace: replaceLines.join("\n"),
      });
    } else {
      i++;
    }
  }

  return blocks;
}

/**
 * Apply SEARCH/REPLACE blocks to file content.
 * Each SEARCH must match exactly once. Returns new content + unified diff.
 */
export function applyPatchToContent(originalContent: string, patchText: string): PatchResult {
  const blocks = parsePatchBlocks(patchText);
  if (blocks.length === 0) {
    return { ok: false, appliedBlocks: 0, totalBlocks: 0, error: "No valid SEARCH/REPLACE blocks found in patch" };
  }

  let content = originalContent;
  let applied = 0;

  for (const block of blocks) {
    const occurrences = content.split(block.search).length - 1;
    if (occurrences === 0) {
      return {
        ok: false,
        appliedBlocks: applied,
        totalBlocks: blocks.length,
        error: `SEARCH block not found (block ${applied + 1}):\n${block.search.slice(0, 200)}`,
      };
    }
    if (occurrences > 1) {
      return {
        ok: false,
        appliedBlocks: applied,
        totalBlocks: blocks.length,
        error: `SEARCH block matches ${occurrences} times (must be unique). Block ${applied + 1}:\n${block.search.slice(0, 200)}`,
      };
    }
    content = content.replace(block.search, block.replace);
    applied++;
  }

  return {
    ok: true,
    appliedBlocks: applied,
    totalBlocks: blocks.length,
    newContent: content,
    diff: makeUnifiedDiff(originalContent, content),
  };
}

/**
 * Apply a patch to a file on disk. Creates backup first.
 */
export function applyPatchToFile(filePath: string, patchText: string): PatchResult {
  if (!fs.existsSync(filePath)) {
    return { ok: false, appliedBlocks: 0, totalBlocks: 0, error: `File not found: ${filePath}` };
  }
  const original = fs.readFileSync(filePath, "utf8");
  const result = applyPatchToContent(original, patchText);
  if (!result.ok || result.newContent === undefined) return result;

  // Backup before write
  const backupPath = filePath + ".supa-backup";
  fs.writeFileSync(backupPath, original, "utf8");
  fs.writeFileSync(filePath, result.newContent, "utf8");
  return result;
}

/**
 * Revert a file to its .supa-backup version.
 */
export function revertFile(filePath: string): { ok: boolean; message: string } {
  const backupPath = filePath + ".supa-backup";
  if (!fs.existsSync(backupPath)) {
    return { ok: false, message: `No backup found for ${filePath}` };
  }
  const backup = fs.readFileSync(backupPath, "utf8");
  fs.writeFileSync(filePath, backup, "utf8");
  fs.unlinkSync(backupPath);
  return { ok: true, message: `Reverted ${filePath} to backup` };
}

function makeUnifiedDiff(oldText: string, newText: string): string {
  const oldLines = oldText.split(/\r?\n/);
  const newLines = newText.split(/\r?\n/);
  const lines: string[] = [];
  const max = Math.max(oldLines.length, newLines.length);
  for (let i = 0; i < max; i++) {
    const o = oldLines[i];
    const n = newLines[i];
    if (o === n) {
      lines.push(`  ${o ?? ""}`);
    } else {
      if (o !== undefined) lines.push(`- ${o}`);
      if (n !== undefined) lines.push(`+ ${n}`);
    }
  }
  return lines.join("\n");
}
