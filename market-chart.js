export const candleTimeframes = {
  "1m": 60, "2m": 120, "3m": 180, "5m": 300, "10m": 600, "15m": 900,
  "30m": 1800, "1h": 3600, "2h": 7200, "4h": 14400, "8h": 28800, "1D": 86400,
};

export const defaultChartView = { count: 72, right: null };
export const chartHistoryLimit = 6000;

export function mergeCandles(existing, incoming, older = false) {
  const candles = new Map();
  for (const candle of older ? incoming : existing) candles.set(candle.t, candle);
  for (const candle of older ? existing : incoming) candles.set(candle.t, candle);
  return [...candles.values()].sort((a, b) => a.t - b.t);
}

function rightIndex(candles, time) {
  if (time == null) return candles.length - 1;
  let low = 0;
  let high = candles.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (candles[middle].t <= time) low = middle + 1;
    else high = middle;
  }
  return Math.max(0, low - 1);
}

export function candleWindow(candles, view) {
  const end = rightIndex(candles, view.right) + 1;
  return { start: Math.max(0, end - view.count), end };
}

export function shiftChart(candles, view, amount) {
  if (!candles.length) return view;
  const right = Math.max(Math.min(view.count, candles.length) - 1, rightIndex(candles, view.right) + amount);
  return { ...view, right: right >= candles.length - 1 ? null : candles[right].t };
}

export function zoomChart(candles, view, factor, anchor = 1) {
  const count = Math.max(12, Math.min(600, Math.round(view.count * factor)));
  if (!candles.length || view.right == null && anchor === 1) return { ...view, count };
  const { start, end } = candleWindow(candles, view);
  const fraction = Math.max(0, Math.min(1, anchor));
  const fixed = start + Math.max(0, end - start - 1) * fraction;
  const right = Math.max(Math.min(count, candles.length) - 1, Math.round(fixed + (count - 1) * (1 - fraction)));
  return { count, right: right >= candles.length - 1 ? null : candles[right].t };
}

const clock = new Intl.DateTimeFormat([], { hour: "2-digit", minute: "2-digit" });
const day = new Intl.DateTimeFormat([], { month: "short", day: "numeric" });

export function candleLabel(epoch, granularity, span) {
  const date = new Date(epoch * 1000);
  return granularity >= 86400 || span >= 86400 ? day.format(date) : clock.format(date);
}

export function positionLevels(position) {
  if (!position) return [];
  return [
    { label: "Entry", price: Number(position.entry_price), color: "#7ABEFF" },
    { label: "TP", price: Number(position.tp_price), color: "#20B5A5" },
    { label: "SL", price: Number(position.sl_price), color: "#FF6B74" },
  ].filter(level => Number.isFinite(level.price) && level.price > 0);
}

export function positionLevelPnl(position, level, currency) {
  if (!position || !["SL", "TP"].includes(level.label)) return null;
  const reported = position[level.label === "SL" ? "mt5_sl_pnl" : "mt5_tp_pnl"];
  if (reported != null && Number.isFinite(Number(reported))) return Number(reported);
  const entry = Number(position.entry_price);
  const perPoint = Number(position.lots) * Number(position.contract_size) || Number(position.usd_per_pt);
  const side = String(position.direction).toUpperCase();
  const direction = ["BUY", "UP", "LONG"].includes(side) ? 1 : ["SELL", "DOWN", "SHORT"].includes(side) ? -1 : 0;
  if (currency !== "USD" || !direction || !(entry > 0) || !(perPoint > 0)
      || !Number.isFinite(entry) || !Number.isFinite(perPoint)) return null;
  return direction * (level.price - entry) * perPoint;
}

export function positionInWindow(candles, granularity, openedAt) {
  const opened = Date.parse(openedAt) / 1000;
  if (!candles.length || opened >= candles.at(-1).t + granularity) return null;
  return { entryIndex: opened >= candles[0].t ? rightIndex(candles, opened) : -1 };
}

export function drawPositionLevels(ctx, levels, entryIndex, step, priceY, plot, formatPrice) {
  const labels = levels.map(level => ({ ...level, y: priceY(level.price) })).sort((a, b) => a.y - b.y);
  ctx.save();
  ctx.font = '600 11px "JetBrains Mono", monospace';
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  for (const { label, color, y } of labels) {
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.setLineDash(label === "Entry" ? [] : [6, 4]);
    ctx.beginPath();
    ctx.moveTo(12, y);
    ctx.lineTo(plot.right, y);
    ctx.stroke();
    if (label === "Entry" && entryIndex >= 0) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(12 + (entryIndex + 0.5) * step, y, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.setLineDash([]);
  const spacing = 19;
  let nextY = plot.top + 9;
  for (const [index, level] of labels.entries()) {
    const price = level.label + " " + formatPrice(level.price);
    const text = level.estimatedPnl == null ? price : price + " · Est. " + level.estimatedPnl;
    const width = Math.min(plot.right - 30, ctx.measureText(text).width + 12);
    const labelX = plot.right - width - 12;
    const labelY = Math.max(nextY, Math.min(level.y, plot.bottom - 9 - (labels.length - index - 1) * spacing));
    ctx.strokeStyle = level.color;
    ctx.beginPath();
    ctx.moveTo(plot.right - 5, level.y);
    ctx.lineTo(plot.right - 5, labelY);
    ctx.lineTo(labelX + width, labelY);
    ctx.stroke();
    ctx.fillStyle = "#0D1018";
    ctx.fillRect(labelX, labelY - 8, width, 16);
    ctx.strokeRect(labelX + 0.5, labelY - 7.5, width - 1, 15);
    ctx.fillStyle = level.color;
    ctx.fillText(text, labelX + 6, labelY, width - 12);
    nextY = labelY + spacing;
  }
  ctx.restore();
}
