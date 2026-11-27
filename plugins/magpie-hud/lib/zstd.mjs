// 统一 zstd 解压适配：优先使用 fzstd（纯 JS，Bun / Node 22.0+ 通用），
// 缺失时自动回落到 Node 22.15+ / 24 内置的 node:zlib zstdDecompressSync。
// 这样即使未安装 node_modules/fzstd，引擎、会话真值与全部单测也能正常运转。
import * as zlib from "node:zlib";

const fzstd = await import("fzstd").catch(() => null);
const nativeDecompress = typeof zlib.zstdDecompressSync === "function" ? zlib.zstdDecompressSync : null;

export const MAGIC = Uint8Array.from([0x28, 0xb5, 0x2f, 0xfd]);
export const hasZstd = Boolean(fzstd?.decompress || nativeDecompress);

/**
 * 整块解压（适合单个完整帧或多帧完整缓冲）。
 * @param {Uint8Array|Buffer} input
 * @returns {Uint8Array}
 */
export function zstdDecompress(input) {
  const u8 = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (fzstd?.decompress) return fzstd.decompress(u8);
  if (nativeDecompress) return new Uint8Array(nativeDecompress(u8));
  throw new Error("no zstd decoder available (install fzstd or use Node >= 22.15)");
}

function findFrameStarts(buf) {
  const out = [];
  outer: for (let i = 0; i + 4 <= buf.length; i += 1) {
    if (buf[i] !== MAGIC[0]) continue;
    for (let k = 1; k < 4; k += 1) if (buf[i + k] !== MAGIC[k]) continue outer;
    out.push(i);
  }
  return out;
}

/**
 * 流式/容错多帧解码：出错时保留已经成功解出的前缀文本，并在 error 中汇报错误。
 * 分块喂入（256KB）避免 fzstd 在万帧大文件上触发栈溢出。
 * @param {Uint8Array|Buffer} raw
 * @param {number} [offset=0]
 * @returns {{text: string, error: string|null}}
 */
export function decodeZstdStream(raw, offset = 0) {
  const slice = raw instanceof Uint8Array ? raw.subarray(offset) : new Uint8Array(raw).subarray(offset);
  if (slice.length === 0) return { text: "", error: null };

  if (fzstd?.Decompress) {
    let text = "";
    let error = null;
    const dec = new fzstd.Decompress((chunk) => {
      text += Buffer.from(chunk).toString("utf8");
    });
    const CHUNK = 256 * 1024;
    try {
      for (let i = 0; i < slice.length; i += CHUNK) {
        dec.push(slice.subarray(i, Math.min(slice.length, i + CHUNK)));
      }
    } catch (e) {
      error = String(e?.message ?? e);
    }
    return { text, error };
  }

  if (!nativeDecompress) {
    return { text: "", error: "no-zstd-decoder" };
  }

  // 按魔数切分逐帧解压：Node 24 的 zlib.zstdDecompressSync 遇到多帧拼接只解首帧，
  // 且单帧路径也能保留尾部损坏前的合法前缀。
  const starts = findFrameStarts(slice);
  if (starts.length <= 1) {
    try {
      const out = nativeDecompress(slice);
      return { text: Buffer.from(out).toString("utf8"), error: null };
    } catch (e) {
      return { text: "", error: String(e?.message ?? e) };
    }
  }
  if (starts[0] !== 0) {
    return { text: "", error: "invalid-zstd-header" };
  }
  let text = "";
  let error = null;
  for (let i = 0; i < starts.length; i += 1) {
    const start = starts[i];
    let decoded = false;
    // 压缩数据内部偶发出现魔数时，合并后续候选再试（最多跨 4 格）
    for (let span = 1; span <= 4 && i + span <= starts.length; span += 1) {
      const end = i + span < starts.length ? starts[i + span] : slice.length;
      try {
        const out = nativeDecompress(slice.subarray(start, end));
        text += Buffer.from(out).toString("utf8");
        i += span - 1;
        decoded = true;
        break;
      } catch (e) {
        error = String(e?.message ?? e);
      }
    }
    if (!decoded) break;
    error = null;
  }
  return { text, error };
}
