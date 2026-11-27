// Loomy (iFlytek CAccount) HMAC-SHA1 signed SMS code login.
// Zero dependencies; matches Loomy desktop client's account signing contract.

import { createHash, createHmac, randomUUID } from "node:crypto";

export const LOOMY_ACCOUNT_BASE = "https://account.xfinfr.com";
const ACCESS_KEY_ID = "2thryby66wxi53sk";
const ACCESS_KEY_SECRET = "zsak6eadrbawz683wf5r3m2snrwj868r";
const APP_ID = "GM3LOOMY";
const SESSION_TTL_SECONDS = 14 * 24 * 3600;

export function loomyContentMd5(body) {
  if (!body) return "";
  return createHash("md5").update(body, "utf8").digest("base64");
}

function escapeRfc3986(value) {
  return encodeURIComponent(value)
    .replace(/!/g, "%21")
    .replace(/'/g, "%27")
    .replace(/\(/g, "%28")
    .replace(/\)/g, "%29")
    .replace(/\*/g, "%2A");
}

function buildEscapedPath(rawPath) {
  let clean = rawPath.startsWith("/") ? rawPath : "/" + rawPath;
  if (clean.length > 1 && clean.endsWith("/")) clean = clean.slice(0, -1);
  return clean.split("/").map((seg) => (seg.length > 0 ? escapeRfc3986(seg) : "")).join("/");
}

export function buildLoomySigningString({ method, path, body = "", contentType = "application/json", date, nonce }) {
  return [
    method.toUpperCase(),
    buildEscapedPath(path),
    "",
    loomyContentMd5(body),
    contentType,
    date,
    nonce,
    "",
    "",
  ].join("\n");
}

export function loomySignHeaders({ method, path, body = "", contentType = "application/json", date = new Date().toUTCString(), nonce = randomUUID() }) {
  const stringToSign = buildLoomySigningString({ method, path, body, contentType, date, nonce });
  const sig = createHmac("sha1", ACCESS_KEY_SECRET).update(stringToSign, "utf8").digest("base64");
  const headers = {
    Authorization: `account ${ACCESS_KEY_ID}:${sig}`,
    Date: date,
    Nonce: nonce,
    "Content-Type": contentType,
  };
  const md5 = loomyContentMd5(body);
  if (md5) headers["Content-MD5"] = md5;
  return headers;
}

function buildEnvelope(param) {
  return {
    base: {
      appid: APP_ID,
      modelid: "Web",
      version: "1.0.0",
      devid: "web",
      ua: "Loomy|Desktop|Electron|macOS",
      traceid: randomUUID().replace(/-/g, ""),
    },
    param,
  };
}

async function postAccount(path, param, fetcher = fetch) {
  const serialized = JSON.stringify(buildEnvelope(param));
  const headers = loomySignHeaders({ method: "POST", path, body: serialized });
  const res = await fetcher(LOOMY_ACCOUNT_BASE + path, {
    method: "POST",
    headers,
    body: serialized,
    signal: AbortSignal.timeout(30_000),
  });
  const json = await res.json().catch(() => null);
  const code = String(json?.result?.code ?? json?.code ?? "");
  const desc = String(json?.result?.desc ?? json?.desc ?? json?.message ?? "");
  if (!res.ok || (code && code !== "000000" && code !== "0")) {
    throw new Error(`Loomy 账号接口失败（${code || res.status}）：${desc || "未知错误"}`);
  }
  return json?.data ?? json?.result ?? json;
}

export async function sendLoomySmsCode(phone, fetcher = fetch) {
  const data = await postAccount("/login/phone/sendMsgCode", { ccode: "86", phone, expire: 300 }, fetcher);
  return String(data?.msgid ?? data?.msgId ?? "");
}

export async function verifyLoomySmsCode({ phone, code, msgid }, fetcher = fetch) {
  const data = await postAccount(
    "/login/phone/checkCode",
    { ccode: "86", phone, mcode: code, msgid, expire: SESSION_TTL_SECONDS },
    fetcher,
  );
  const session = String(data?.session ?? data?.token ?? "").trim();
  const userid = String(data?.userid ?? data?.uid ?? "").trim();
  if (!session) throw new Error("Loomy 短信登录响应缺少 session");
  return { session, userid, expires: Date.now() + SESSION_TTL_SECONDS * 1000 };
}

export function loomySmsMethod() {
  return {
    type: "oauth",
    label: "Loomy 手机验证码登录（推荐）",
    prompts: [
      {
        type: "text",
        key: "phone",
        message: "请输入中国大陆手机号（+86，11 位数字）",
        placeholder: "13800138000",
        validate: (v) => (/^1\d{10}$/.test(String(v ?? "").trim()) ? undefined : "请输入 11 位大陆手机号"),
      },
    ],
    async authorize(inputs) {
      const phone = String(inputs?.phone ?? "").trim();
      if (!/^1\d{10}$/.test(phone)) throw new Error("请输入 11 位大陆手机号");
      const msgid = await sendLoomySmsCode(phone);
      return {
        url: "",
        method: "code",
        instructions: `已向 ${phone} 发送短信验证码（5 分钟内有效），请在下方输入收到的验证码。`,
        async callback(codeValue) {
          try {
            const mcode = String(codeValue ?? "").trim();
            if (!mcode) return { type: "failed", error: "请输入短信验证码" };
            const res = await verifyLoomySmsCode({ phone, code: mcode, msgid });
            return {
              type: "success",
              access: res.session,
              key: res.session,
              expires: res.expires,
              accountId: res.userid || phone,
              label: phone,
            };
          } catch (error) {
            return { type: "failed", error: String(error?.message ?? error) };
          }
        },
      };
    },
  };
}
