// 视图 5：Agent 间与人机协作消息链（支持点击按需展开完整回复正文）
import { agentAvatar, el } from "../shared/components.mjs";
import { ago } from "../shared/format.mjs";
import { clientMeta } from "../shared/icons.mjs";
import { api } from "../shared/api.mjs";

const STATE_MAP = {
  done: ["ok", "已回答"],
  replied: ["ok", "已回复"],
  refused: ["bad", "被拒"],
  expired: ["bad", "过期"],
  queued: ["", "排队中"],
  taken: ["live", "已取"],
  started: ["live", "处理中"],
};

export function renderMessagesView(body, actEl, ctx) {
  const { store } = ctx;
  const rows = Array.isArray(store.state?.messages) ? store.state.messages : [];
  actEl.replaceChildren(el("span", "muted tabular", `共 ${rows.length} 条记录`));

  if (!rows.length) {
    body.replaceChildren(el("div", "empty-box", "还没有消息记录。你从会话检视台发出的消息，或 Agent 之间通过 MCP send_message 传递的消息，都会按时间线记录在此。"));
    return;
  }

  const list = el("div", "msg-list");
  for (const m of rows.slice(0, 50)) {
    const fromMeta = clientMeta(m.from?.client);
    const toMeta = clientMeta(m.to?.client);
    const [lv, label] = STATE_MAP[m.state] ?? ["", m.state || "未知"];

    const card = el("div", "msg-card");
    const top = el("div", "msg-top");
    top.append(agentAvatar(m.from?.client, 22));
    const route = el("div", "msg-route");
    route.textContent = `${m.from?.title || fromMeta.name} → ${m.to?.title || toMeta.name}`;
    top.append(route, agentAvatar(m.to?.client, 22));
    top.append(el("span", "mh-pill " + lv, label));
    top.append(el("span", "muted tabular", ago(m.sentAtMs)));

    if (m.id && (m.state === "done" || m.state === "replied")) {
      const btn = el("button", "mh-btn ghost", "查看回复");
      btn.type = "button";
      btn.style.height = "22px";
      btn.addEventListener("click", async () => {
        const existing = card.querySelector(".msg-ans");
        if (existing) { existing.remove(); btn.textContent = "查看回复"; return; }
        btn.disabled = true;
        btn.textContent = "读取中…";
        try {
          const detail = await api.message(m.id);
          const pre = el("pre", "msg-ans", detail.answer || detail.reason || "(无正文内容)");
          card.append(pre);
          btn.textContent = "收起";
        } catch (err) {
          card.append(el("pre", "msg-ans", "读取失败：" + String(err?.message ?? err)));
          btn.textContent = "重试";
        }
        btn.disabled = false;
      });
      top.append(btn);
    }

    card.append(top);
    const subBits = [];
    if (m.id) subBits.push("ID " + m.id);
    if (m.fingerprint) subBits.push("指纹 " + String(m.fingerprint).slice(0, 10));
    if (subBits.length) {
      const sub = el("div", "qwin-sub", subBits.join(" · "));
      card.append(sub);
    }
    list.append(card);
  }

  body.replaceChildren(list);
}
