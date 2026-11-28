/* ═══ 月供簿 · 房贷计算所 —— 逻辑层 ═══ */
"use strict";

const $ = (s) => document.querySelector(s);
const $$ = (s) => document.querySelectorAll(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
window.addEventListener("error", (e) => { $("#errSink").textContent += "ERR:" + e.message + ";"; });

const fmt = (n) => Math.round(n).toLocaleString("zh-CN");
const fmt2 = (n) => n.toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/* ═══ 页签 ═══ */
$("#tabs").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  $$("#tabs button").forEach((x) => x.classList.toggle("on", x === b));
  $$(".view").forEach((v) => (v.hidden = v.id !== "v-" + b.dataset.t));
});

/* ═══ 贷款类型切换 ═══ */
$$('input[name="loanType"]').forEach((r) => r.addEventListener("change", () => {
  const t = document.querySelector('input[name="loanType"]:checked').value;
  $("#fundRow").hidden = t === "biz";
  $("#fundRateRow").hidden = t === "biz";
  $("#rateHint").textContent = t === "biz" ? "现行 LPR 附近" : "商贷 + 公积金各算各的";
}));

/* ═══ 核心算法 ═══ */
/* 单笔贷款：返回 { months, rows[], monthly, totalInterest, totalPay } */
function loanSchedule(principal, annualRate, years, mode) {
  const n = Math.round(years * 12);
  const r = annualRate / 100 / 12;
  const rows = [];
  let bal = principal;
  let totalInterest = 0;
  let monthlyFixed = 0;
  if (mode === "benxi") {
    monthlyFixed = r === 0 ? principal / n : principal * r * Math.pow(1 + r, n) / (Math.pow(1 + r, n) - 1);
  }
  for (let k = 1; k <= n; k++) {
    const interest = bal * r;
    let principalPart;
    if (mode === "benxi") {
      principalPart = monthlyFixed - interest;
    } else {
      principalPart = principal / n;
    }
    if (k === n) principalPart = bal; /* 末期收敛 */
    bal -= principalPart;
    if (bal < 0.005) bal = 0;
    totalInterest += interest;
    rows.push({ k, pay: principalPart + interest, pr: principalPart, int: interest, bal });
  }
  const monthly = mode === "benxi" ? monthlyFixed : rows[0].pay;
  return { months: n, rows, monthly, totalInterest, totalPay: principal + totalInterest };
}

/* 当前方案（可组合） */
let plan = null;
function readPlan() {
  const type = document.querySelector('input[name="loanType"]:checked').value;
  const mode = document.querySelector('input[name="payType"]:checked').value;
  const years = Math.min(50, Math.max(1, +$("#years").value || 30));
  const parts = [];
  if (type === "biz" || type === "mix") {
    parts.push({ name: "商贷", p: (+$("#bizAmt").value || 0) * 1e4, rate: +$("#bizRate").value || 3.6 });
  }
  if (type === "fund" || type === "mix") {
    parts.push({ name: "公积金", p: (+$("#fundAmt").value || 0) * 1e4, rate: +$("#fundRate").value || 2.85 });
  }
  if (type === "fund" && parts.length === 1) {
    /* 公积金单独贷时也允许有额（fundRow 只在 mix 显示，fund 用主输入） */
    parts[0].p = (+$("#fundAmt").value || 0) * 1e4;
  }
  const scheds = parts.map((pt) => ({ pt, s: loanSchedule(pt.p, pt.rate, years, mode) }));
  return { type, mode, years, parts: scheds };
}

/* ═══ 计算并渲染 ═══ */
function calc() {
  plan = readPlan();
  const totalP = plan.parts.reduce((s, x) => s + x.pt.p, 0);
  const totalI = plan.parts.reduce((s, x) => s + x.s.totalInterest, 0);
  const monthly = plan.parts.reduce((s, x) => s + x.s.monthly, 0);
  const totalPay = totalP + totalI;

  $("#kMonthly").textContent = plan.mode === "benxi" ? fmt(monthly) : fmt2(monthly) + " 起";
  $("#kMonthlySub").textContent = plan.mode === "benxi" ? "元 / 月（固定）" : "元 / 首月，逐月递减";
  $("#kInterest").textContent = fmt(totalI / 1e4) + " 万";
  $("#kInterestSub").textContent = fmt(totalI) + " 元";
  $("#kTotal").textContent = fmt(totalPay / 1e4) + " 万";
  $("#kTotalSub").textContent = "本金 " + fmt(totalP / 1e4) + " 万 + 利息";
  $("#kRatio").textContent = (totalI / totalPay * 100).toFixed(1) + "%";

  const typeName = { biz: "商贷", fund: "公积金", mix: "组合贷" }[plan.type];
  const modeName = plan.mode === "benxi" ? "等额本息" : "等额本金";
  const partTxt = plan.parts.map((x) => x.pt.name + " " + (x.pt.p / 1e4) + " 万 @" + x.pt.rate + "%").join(" + ");
  $("#calcNote").innerHTML = "方案：" + typeName + "（" + partTxt + "）· " + plan.years + " 年 · " + modeName +
    "<br>" + (plan.mode === "benjin" ? "末月月供约 " + fmt2(plan.parts.reduce((s, x) => s + x.s.rows[x.s.rows.length - 1].pay, 0)) + " 元" :
    "每月还款额恒定，其中本金占比逐月上升");
  $("#stScheme").textContent = typeName + " " + (totalP / 1e4) + " 万 · " + plan.years + " 年 · " + modeName;
  $("#detailSub").textContent = "—— " + partTxt + " · " + modeName;

  drawChart();
  renderLedger();
  renderPrepay();
}

/* 合并行（组合贷按月加总） */
function mergedRows() {
  if (plan.parts.length === 1) return plan.parts[0].s.rows;
  const n = plan.parts[0].s.rows.length;
  const out = [];
  for (let k = 0; k < n; k++) {
    const m = { k: k + 1, pay: 0, pr: 0, int: 0, bal: 0 };
    plan.parts.forEach((x) => {
      const r = x.s.rows[k];
      m.pay += r.pay; m.pr += r.pr; m.int += r.int; m.bal += r.bal;
    });
    out.push(m);
  }
  return out;
}

/* ═══ 剩余本金曲线 ═══ */
function drawChart() {
  const c = $("#balChart");
  const ctx = c.getContext("2d");
  const W = c.width, H = c.height;
  const rows = mergedRows();
  const totalP = plan.parts.reduce((s, x) => s + x.pt.p, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = "#f7f9fc";
  ctx.fillRect(0, 0, W, H);

  const padL = 70, padB = 26, padT = 14, padR = 14;
  const plotW = W - padL - padR, plotH = H - padT - padB;

  /* 网格与 Y 轴 */
  ctx.strokeStyle = "#dfe5ee";
  ctx.fillStyle = "#8a94a4";
  ctx.font = "11px Consolas";
  ctx.textAlign = "right";
  for (let i = 0; i <= 4; i++) {
    const y = padT + plotH - plotH * i / 4;
    ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(W - padR, y); ctx.stroke();
    ctx.fillText((totalP / 1e4 * i / 4).toFixed(0) + " 万", padL - 8, y + 4);
  }
  ctx.textAlign = "center";
  const years = plan.years;
  for (let yi = 0; yi <= years; yi += Math.max(1, Math.ceil(years / 10))) {
    const x = padL + plotW * yi / years;
    ctx.fillText("第" + yi + "年", x, H - 8);
  }

  const n = rows.length;
  const px = (i) => padL + plotW * i / n;
  const py = (v) => padT + plotH - plotH * (v / totalP);

  /* 已还本金面积（蓝） */
  ctx.beginPath();
  ctx.moveTo(px(0), py(0));
  rows.forEach((r, i) => ctx.lineTo(px(i + 1), py(totalP - r.bal)));
  ctx.lineTo(px(n), py(0));
  ctx.closePath();
  ctx.fillStyle = "rgba(27,58,107,.28)";
  ctx.fill();

  /* 剩余本金线（金） */
  ctx.beginPath();
  rows.forEach((r, i) => { const X = px(i + 1), Y = py(r.bal); i === 0 ? ctx.moveTo(X, Y) : ctx.lineTo(X, Y); });
  ctx.strokeStyle = "#b8933e";
  ctx.lineWidth = 2.4;
  ctx.stroke();

  /* 半程标注 */
  const half = Math.floor(n / 2);
  ctx.fillStyle = "#12294f";
  ctx.font = "bold 12px Consolas";
  ctx.textAlign = "left";
  ctx.fillText("过半剩 " + (rows[half].bal / 1e4).toFixed(1) + " 万", px(half) + 6, py(rows[half].bal) - 8);
}

/* ═══ 逐年台账（可展开） ═══ */
let openYear = -1;
function renderLedger() {
  const rows = mergedRows();
  const tbody = $("#ledgerBody");
  tbody.innerHTML = "";
  const yTotal = Math.ceil(rows.length / 12);
  for (let y = 0; y < yTotal; y++) {
    const seg = rows.slice(y * 12, y * 12 + 12);
    const intY = seg.reduce((s, r) => s + r.int, 0);
    const payY = seg.reduce((s, r) => s + r.pay, 0);
    const tr = document.createElement("tr");
    tr.className = "year";
    tr.innerHTML =
      "<td>▸ 第 " + (y + 1) + " 年</td><td>" + fmt2(payY / seg.length) + "×" + seg.length +
      "</td><td>—</td><td class='neg'>" + fmt(intY) + "</td><td>" + fmt(seg[seg.length - 1].bal) + "</td>";
    tr.addEventListener("click", () => { openYear = openYear === y ? -1 : y; renderLedger(); });
    tbody.appendChild(tr);
    if (openYear === y) {
      seg.forEach((r) => {
        const m = document.createElement("tr");
        m.className = "month";
        m.innerHTML = "<td>　第 " + r.k + " 期</td><td>" + fmt2(r.pay) + "</td><td>" + fmt2(r.pr) +
          "</td><td>" + fmt2(r.int) + "</td><td>" + fmt(r.bal) + "</td>";
        tbody.appendChild(m);
      });
    }
  }
}

/* ═══ 提前还款模拟 ═══ */
function renderPrepay() {
  if (!plan) return;
  const rows = mergedRows();
  const totalP = plan.parts.reduce((s, x) => s + x.pt.p, 0);
  const totalI = plan.parts.reduce((s, x) => s + x.s.totalInterest, 0);
  const mode = plan.mode;

  const after = Math.min(rows.length - 1, Math.max(1, +$("#ppAfter").value || 36));
  const ppAmt = Math.max(0, (+$("#ppAmt").value || 0)) * 1e4;
  const ppMode = document.querySelector('input[name="ppMode"]:checked').value;

  const balAfter = rows[after - 1].bal;
  const rest = rows.slice(after);
  const remainInterest = rest.reduce((s, r) => s + r.int, 0);
  const remainPay = rest.reduce((s, r) => s + r.pay, 0);

  const cmpBody = $("#cmpBody");
  cmpBody.innerHTML = "";

  if (!ppAmt || ppAmt >= balAfter) {
    $("#ppNote").textContent = ppAmt >= balAfter
      ? "此时剩余本金仅 " + fmt(balAfter) + " 元，还不了这么多 —— 调小提前还款额。"
      : "输入提前还款额后按「模拟对比」。当前剩余本金 " + fmt(balAfter) + " 元（已还 " + after + " 期）。";
    return;
  }

  const bal2 = balAfter - ppAmt;
  const nRest = rows.length - after;
  /* 组合贷取加权等效月利率 */
  const eqRate = plan.parts.reduce((s, x) => s + x.pt.rate * x.pt.p, 0) / totalP / 100 / 12;

  let newMonthly, newMonths, newInterest;
  if (mode === "benxi") {
    const oldMonthly = rows[after].pay;
    if (ppMode === "term") {
      newMonthly = oldMonthly;
      newMonths = eqRate === 0 ? bal2 / newMonthly : Math.ceil(-Math.log(1 - bal2 * eqRate / newMonthly) / Math.log(1 + eqRate));
      newInterest = newMonthly * newMonths - bal2;
    } else {
      newMonths = nRest;
      newMonthly = eqRate === 0 ? bal2 / nRest : bal2 * eqRate * Math.pow(1 + eqRate, nRest) / (Math.pow(1 + eqRate, nRest) - 1);
      newInterest = newMonthly * nRest - bal2;
    }
  } else {
    /* 等额本金：月本金 = 剩余本金 / 剩余期数 */
    const prMonth = bal2 / nRest;
    if (ppMode === "term") {
      newMonths = Math.ceil(bal2 / prMonth);
      newInterest = 0;
      let b = bal2;
      for (let k = 0; k < newMonths; k++) { newInterest += b * eqRate; b -= prMonth; }
    } else {
      newMonths = nRest;
      newMonthly = prMonth + bal2 * eqRate;
      newInterest = 0;
      let b = bal2;
      for (let k = 0; k < newMonths; k++) { newInterest += b * eqRate; b -= prMonth; }
    }
  }

  const oldInterest = remainInterest;
  const oldMonths = nRest;
  const oldPay = remainPay;
  const newPay = newMonthly * newMonths;
  const rowsOut = [
    ["剩余本金", fmt(balAfter) + " 元", fmt(bal2) + " 元", "−" + fmt(ppAmt) + " 元"],
    ["月供", fmt2(rows[after].pay) + " 元", mode === "benxi" ? fmt2(newMonthly) + " 元" : fmt2(newMonthly) + " 元起", ""],
    ["剩余期数", oldMonths + " 期", newMonths + " 期", (oldMonths - newMonths) + " 期"],
    ["剩余利息", fmt(oldInterest) + " 元", fmt(newInterest) + " 元", fmt(oldInterest - newInterest) + " 元"],
    ["剩余总支出", fmt(oldPay) + " 元", fmt(newPay) + " 元", fmt(oldPay - newPay) + " 元"],
  ];
  rowsOut.forEach((r) => {
    const tr = document.createElement("tr");
    tr.innerHTML = "<td>" + r[0] + "</td><td>" + r[1] + "</td><td>" + r[2] + "</td><td class='gain'>" + (r[3] || "—") + "</td>";
    cmpBody.appendChild(tr);
  });

  $("#ppNote").innerHTML = "已还 " + after + " 期后一次性还入 " + fmt(ppAmt) + " 元，选择「" +
    (ppMode === "term" ? "缩短年限" : "减少月供") + "」：" +
    (ppMode === "term"
      ? "年限缩短 " + (oldMonths - newMonths) + " 期（约 " + ((oldMonths - newMonths) / 12).toFixed(1) + " 年）"
      : "月供降为约 " + fmt2(newMonthly) + " 元") +
    "，剩余利息省下 <b>" + fmt(oldInterest - newInterest) + "</b> 元。等额本金方式下月供仍逐月递减。";
}

$("#doCalc").addEventListener("click", calc);
$("#doPrepay").addEventListener("click", renderPrepay);
$$('input[name="ppMode"]').forEach((r) => r.addEventListener("change", renderPrepay));

/* 初始精算 */
calc();
