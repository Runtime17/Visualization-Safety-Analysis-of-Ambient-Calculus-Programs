/**
 * ai_assistant.js  —  AI Guide for the Ambient Calculus Simulator
 *
 * Changes in this version:
 *  • Panel is embedded as a proper RIGHT sidebar column (not floating overlay)
 *  • Advanced tabbed UI: Valid Ops | AI Analysis | Tips
 *  • Active nodes → green fill  |  Idle/no-process nodes → red-tinted fill
 *  • Patches: nextStep, applyOperation, applyCreateOperation,
 *             Ambient.prototype.addProcess, executeTargetedOperation,
 *             handleInOperation, handleOutOperation, resetSimulation,
 *             visualize (for node coloring)
 */

// ─────────────────────────────────────────────────────────────────────────────
// 0.  CONFIG
// ─────────────────────────────────────────────────────────────────────────────
const AI_CFG = {
  model      : "claude-sonnet-4-20250514",
  max_tokens : 1000,
  voiceRate  : 0.93,
  voicePitch : 1.0,
  voiceVol   : 1.0,
};
window.aiSpeakEnabled = true;

// ─────────────────────────────────────────────────────────────────────────────
// 1.  SPEECH  (Web Speech API, queued)
// ─────────────────────────────────────────────────────────────────────────────
const AISpeech = (() => {
  const synth = window.speechSynthesis;
  let queue = [], busy = false;
  function bestVoice() {
    const v = synth ? synth.getVoices() : [];
    return v.find(x => x.name.includes("Google UK English Female"))
        || v.find(x => x.name.includes("Google US English"))
        || v.find(x => x.lang === "en-US" && !x.localService)
        || v.find(x => x.lang.startsWith("en"))
        || v[0];
  }
  function pump() {
    if (busy || !queue.length || !synth) return;
    busy = true;
    const text = queue.shift();
    const u = new SpeechSynthesisUtterance(text);
    u.rate = AI_CFG.voiceRate; u.pitch = AI_CFG.voicePitch; u.volume = AI_CFG.voiceVol;
    const vc = bestVoice(); if (vc) u.voice = vc;
    u.onend = u.onerror = () => { busy = false; pump(); };
    synth.speak(u);
  }
  return {
    speak(text) {
      if (!window.aiSpeakEnabled || !synth) return;
      if (queue.length > 2) queue = queue.slice(-1);
      queue.push(text);
      if (!synth.getVoices().length) synth.onvoiceschanged = pump; else pump();
    },
    stop() { synth && synth.cancel(); queue = []; busy = false; },
    ok()   { return !!synth; }
  };
})();

// ─────────────────────────────────────────────────────────────────────────────
// 2.  SPEECH TEXT BUILDER
// ─────────────────────────────────────────────────────────────────────────────
function speechFor({ operation, target, value, type, success, blocked }) {
  if (blocked)  return `Operation ${operation} on ambient ${target} is blocked — waiting for conditions.`;
  if (!success) return `Operation ${operation} on ${target} failed.`;
  switch (operation) {
    case "create":      return (type && type !== "Ambient" && type !== "Host")
                          ? `Created a new ${type} agent named ${target} inside ${value || "root"}.`
                          : `Created ambient ${target} inside ${value || "root"}.`;
    case "in":          return `Ambient ${target} moved into ${value}.`;
    case "out":         return `Ambient ${target} moved out of ${value}.`;
    case "open":        return `Ambient ${target} opened and dissolved child ambient ${value}. Its contents are released.`;
    case "lock":        return `Ambient ${target} is now locked. Mobility operations are suspended.`;
    case "release":     return `Ambient ${target} has been unlocked and released.`;
    case "addProcess":  return `Process ${value} was added to ambient ${target}.`;
    case "disconnect":  return `Machine ${target} disconnected. Its agents operate locally.`;
    case "reconnect":   return `Machine ${target} reconnected to the network.`;
    case "recall":      return `Recall initiated for controlled agent ${target}. A control agent is dispatched.`;
    case "create_done": return `Initial tree is ready. You may now run program steps.`;
    default:            return `Executed ${operation} on ${target}.`;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 3.  TREE SERIALIZER
// ─────────────────────────────────────────────────────────────────────────────
function treeSnap(node, depth) {
  node  = node  || ambientTree;
  depth = depth || 0;
  if (!node) return "";
  const pad   = "  ".repeat(depth);
  const flags = (node.isLocked  ? " [LOCKED]"  : "") + (node.isBlocked ? " [BLOCKED]" : "");
  const procs = node.processes && node.processes.length
    ? " | procs:" + node.processes.map(p => p.name + "(" + (p.state||"?") + ")").join(",")
    : "";
  let s = pad + node.name + "(" + (node.type||"Ambient") + flags + procs + ")\n";
  for (const c of (node.children || [])) s += treeSnap(c, depth + 1);
  return s;
}

// ─────────────────────────────────────────────────────────────────────────────
// 4.  LOCAL VALID-OPS COMPUTER
// ─────────────────────────────────────────────────────────────────────────────
function localOps() {
  const ops = [];
  function walk(node) {
    if (!node) return;
    if (node.parent && !node.isLocked) {
      for (const sib of node.parent.children) {
        if (sib !== node && !sib.isLocked)
          ops.push({ op:"in", target:node.name, value:sib.name,
            label:"in(" + node.name + "\u2192" + sib.name + ")",
            desc:'"' + node.name + '" can move INTO sibling "' + sib.name + '"' });
      }
    }
    if (node.parent && node.parent.parent && !node.isLocked && !node.parent.isLocked)
      ops.push({ op:"out", target:node.name, value:node.parent.name,
        label:"out(" + node.name + "\u2190" + node.parent.name + ")",
        desc:'"' + node.name + '" can move OUT of "' + node.parent.name + '"' });
    if (!node.isLocked) {
      for (const c of (node.children || []))
        if (!c.isLocked)
          ops.push({ op:"open", target:node.name, value:c.name,
            label:"open(" + node.name + "\u2237" + c.name + ")",
            desc:'"' + node.name + '" can OPEN child "' + c.name + '"' });
    }
    if (node.name !== "root") {
      if (!node.isLocked)
        ops.push({ op:"lock",    target:node.name, value:null,
          label:"lock(" + node.name + ")", desc:'Lock "' + node.name + '"' });
      else
        ops.push({ op:"release", target:node.name, value:null,
          label:"release(" + node.name + ")", desc:'Unlock "' + node.name + '"' });
      ops.push({ op:"addProcess", target:node.name, value:"P",
        label:"addProc(" + node.name + ")", desc:'Add process to "' + node.name + '"' });
    }
    if (node.type === "Disconnected Machine")
      ops.push(node.isDisconnected
        ? { op:"reconnect",  target:node.name, value:null, label:"reconnect("  + node.name + ")", desc:"Reconnect" }
        : { op:"disconnect", target:node.name, value:null, label:"disconnect(" + node.name + ")", desc:"Disconnect" });
    if (node.type === "Controlled")
      ops.push({ op:"recall", target:node.name, value:"root",
        label:"recall(" + node.name + ")", desc:'Recall agent "' + node.name + '"' });
    for (const c of (node.children || [])) walk(c);
  }
  walk(ambientTree);
  return ops;
}

// ─────────────────────────────────────────────────────────────────────────────
// 5.  NODE ACTIVITY & COLOR
//     active  = has running/ready processes OR modified within 4 s
//     idle    = everything else
// ─────────────────────────────────────────────────────────────────────────────
function nodeActivity(nd) {
  if (nd.isBlocked) return "blocked";
  const hasRunning = nd.processes && nd.processes.some(p => p.state === "running" || p.state === "ready");
  const recentMod  = nd.lastModified && (Date.now() - nd.lastModified < 4000);
  return (hasRunning || recentMod) ? "active" : "idle";
}
function nodeColor(nd) {
  switch (nodeActivity(nd)) {
    case "blocked": return "#ef4444";
    case "active":  return "#22c55e";
    default:        return "#f87171";
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 6.  PATCH visualize() for activity-based colors
// ─────────────────────────────────────────────────────────────────────────────
function patchVisualize() {
  const _orig = window.visualize;
  window.visualize = function() {
    _orig.apply(this, arguments);
    setTimeout(function() {
      d3.selectAll(".node circle")
        .filter(function(d) { return d && d.data && !d3.select(this).classed("process-badge") && !d3.select(this).classed("drag-trail"); })
        .attr("fill", function(d) { return nodeColor(d.data); })
        .attr("stroke", function(d) {
          const c = nodeColor(d.data);
          try { return d3.color(c).darker(0.7); } catch(e) { return c; }
        });
    }, 60);
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 7.  AI SUGGESTIONS via Claude API
// ─────────────────────────────────────────────────────────────────────────────
let _abortCtrl = null;

async function fetchAI(lastInstr) {
  if (_abortCtrl) _abortCtrl.abort();
  _abortCtrl = new AbortController();

  const ops      = localOps();
  const upcoming = instructions.slice(currentIndex, currentIndex + 3)
    .map(function(s,i){ return "  " + (i+1) + ". " + s.operation + "(\"" + s.target + "\"" + (s.value ? "," + s.value : "") + ")"; })
    .join("\n") || "  (none)";

  const prompt = "You are an expert on Ambient Calculus (Cardelli & Gordon) and the 6 mobile agent abstractions from Joshi et al.\n\n"
    + "Current ambient tree:\n```\n" + treeSnap() + "```\n\n"
    + "Last instruction:\n  operation=" + lastInstr.operation + "  target=" + lastInstr.target
    + "  value=" + (lastInstr.value||"—") + "  success=" + (lastInstr.success?1:0)
    + "  blocked=" + (lastInstr.blocked?1:0) + "\n\n"
    + "Locally valid ops (" + ops.length + " total):\n"
    + ops.slice(0,15).map(function(o){ return "  • " + o.desc; }).join("\n") + "\n\n"
    + "Upcoming queue:\n" + upcoming + "\n\n"
    + "Tasks:\n"
    + "1. Confirm which valid ops are meaningful in Ambient Calculus theory.\n"
    + "2. Flag 1-2 ops that demonstrate an interesting concept.\n"
    + "3. If anything is blocked, explain why and how to unblock.\n"
    + "4. Suggest 1-2 manual experiments to try.\n"
    + "5. Write ONE short narration sentence (max 20 words) describing what just happened.\n\n"
    + "Respond ONLY as valid JSON (no markdown fences):\n"
    + '{\n  "analysis": ["bullet 1","bullet 2"],\n  "highlight": "one interesting concept",\n'
    + '  "blocked": "explanation or empty string",\n  "suggestions": ["try this","try that"],\n'
    + '  "narration": "short sentence."\n}';

  setAIStatus("thinking");
  try {
    const res  = await fetch("https://api.anthropic.com/v1/messages", {
      method : "POST",
      headers: { "Content-Type": "application/json" },
      signal : _abortCtrl.signal,
      body   : JSON.stringify({ model: AI_CFG.model, max_tokens: AI_CFG.max_tokens,
        messages: [{ role:"user", content: prompt }] })
    });
    const data = await res.json();
    const raw  = (data.content || []).filter(function(b){ return b.type==="text"; }).map(function(b){ return b.text; }).join("") || "";
    let parsed;
    try   { parsed = JSON.parse(raw.replace(/```json|```/g,"").trim()); }
    catch { parsed = { analysis:[raw], highlight:"", blocked:"", suggestions:[], narration:"" }; }
    renderPanel(parsed, ops);
    setAIStatus("ready");
    // Update narration text in the footer (don't re-speak — action speech already fired)
    if (parsed.narration) {
      var nt = document.getElementById("aiNarrTxt");
      if (nt) nt.textContent = parsed.narration;
      if (window._aiSetNarr) window._aiSetNarr(parsed.narration);
    }
  } catch(e) {
    if (e.name !== "AbortError") { renderPanel(null, ops); setAIStatus("ready"); }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 8.  BUILD PANEL DOM  (embedded right sidebar in .main-container)
// ─────────────────────────────────────────────────────────────────────────────
function buildPanel() {
  if (document.getElementById("aiSidebar")) return;

  /* ── CSS ── */
  const style = document.createElement("style");
  style.id = "aiPanelCSS";
  style.textContent = [
    /* sidebar column */
    "#aiSidebar{width:290px;min-width:260px;max-width:310px;display:flex;flex-direction:column;",
    "background:linear-gradient(160deg,#0f172a 0%,#1e1b4b 100%);border-radius:16px;",
    "border:1px solid rgba(99,102,241,.3);box-shadow:0 8px 40px rgba(0,0,0,.45),inset 0 1px 0 rgba(255,255,255,.06);",
    "overflow:hidden;font-family:'Inter',sans-serif;flex-shrink:0;margin-left:14px;transition:width .3s ease;}",

    "#aiSidebar.ai-col{width:52px;min-width:52px;}",
    "#aiSidebar.ai-col #aiPanelBody{display:none;}",
    "#aiSidebar.ai-col #aiColBtn{transform:rotate(180deg);}",

    /* header */
    "#aiHdr{background:linear-gradient(135deg,#4f46e5,#7c3aed);padding:11px 13px;",
    "display:flex;align-items:center;gap:9px;flex-shrink:0;cursor:pointer;user-select:none;}",
    "#aiHdrIcon{width:30px;height:30px;border-radius:50%;background:rgba(255,255,255,.18);",
    "display:flex;align-items:center;justify-content:center;font-size:16px;flex-shrink:0;",
    "animation:aiPulse 2.5s ease infinite;}",
    "@keyframes aiPulse{0%,100%{box-shadow:0 0 0 2px rgba(255,255,255,.2)}50%{box-shadow:0 0 0 5px rgba(255,255,255,.07)}}",
    "#aiHdrTxt{flex:1;overflow:hidden;}",
    "#aiHdrTitle{font-weight:700;font-size:12.5px;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}",
    "#aiStatDot{display:inline-block;width:7px;height:7px;border-radius:50%;background:#22c55e;margin-right:4px;vertical-align:middle;transition:background .3s;}",
    "#aiStatTxt{font-size:10px;color:rgba(255,255,255,.6);}",
    "#aiColBtn{background:rgba(255,255,255,.15);border:none;border-radius:7px;width:25px;height:25px;",
    "cursor:pointer;color:#fff;font-size:12px;display:flex;align-items:center;justify-content:center;",
    "transition:background .2s,transform .3s;flex-shrink:0;}",
    "#aiColBtn:hover{background:rgba(255,255,255,.3);}",

    /* body */
    "#aiPanelBody{flex:1;display:flex;flex-direction:column;overflow:hidden;}",

    /* voice row */
    "#aiVoiceRow{padding:7px 11px;display:flex;align-items:center;gap:7px;border-bottom:1px solid rgba(255,255,255,.06);flex-shrink:0;}",
    "#aiVoiceRow label{font-size:10.5px;color:rgba(255,255,255,.45);flex:1;}",
    "#aiRespeakBtn{background:rgba(99,102,241,.22);border:1px solid rgba(99,102,241,.4);border-radius:6px;",
    "padding:3px 8px;font-size:10px;color:#a5b4fc;cursor:pointer;white-space:nowrap;transition:background .15s;}",
    "#aiRespeakBtn:hover{background:rgba(99,102,241,.45);}",
    "#aiVoiceBtn{position:relative;width:36px;height:19px;background:#334155;border-radius:10px;",
    "border:none;cursor:pointer;transition:background .25s;flex-shrink:0;}",
    "#aiVoiceBtn.on{background:#22c55e;}",
    "#aiVoiceBtn::after{content:'';position:absolute;top:2px;left:2px;width:15px;height:15px;border-radius:50%;",
    "background:#fff;transition:left .25s;box-shadow:0 1px 3px rgba(0,0,0,.3);}",
    "#aiVoiceBtn.on::after{left:19px;}",

    /* tabs */
    ".ai-tabs{display:flex;border-bottom:1px solid rgba(255,255,255,.07);padding:0 7px;flex-shrink:0;gap:2px;padding-top:7px;}",
    ".ai-tab{flex:1;padding:6px 3px;text-align:center;font-size:10.5px;font-weight:600;color:rgba(255,255,255,.38);",
    "cursor:pointer;border-radius:7px 7px 0 0;transition:all .2s;white-space:nowrap;}",
    ".ai-tab:hover{color:rgba(255,255,255,.7);background:rgba(255,255,255,.05);}",
    ".ai-tab.on{color:#fff;background:rgba(99,102,241,.32);border-bottom:2px solid #818cf8;}",

    /* panes */
    ".ai-pane{display:none;flex:1;overflow-y:auto;padding:10px 11px;}",
    ".ai-pane.on{display:block;}",
    ".ai-pane::-webkit-scrollbar{width:3px;}",
    ".ai-pane::-webkit-scrollbar-thumb{background:#4f46e5;border-radius:2px;}",

    /* chips */
    ".ai-grid{display:flex;flex-wrap:wrap;gap:5px;}",
    ".ai-chip{font-size:10px;padding:4px 8px;border-radius:6px;cursor:pointer;",
    "border:1px solid rgba(99,102,241,.35);background:rgba(99,102,241,.12);",
    "color:#a5b4fc;transition:all .15s;white-space:nowrap;}",
    ".ai-chip:hover{background:rgba(99,102,241,.35);color:#fff;transform:translateY(-1px);}",
    ".c-in{border-color:rgba(59,130,246,.4);background:rgba(59,130,246,.1);color:#93c5fd;}",
    ".c-out{border-color:rgba(245,158,11,.4);background:rgba(245,158,11,.1);color:#fcd34d;}",
    ".c-open{border-color:rgba(139,92,246,.4);background:rgba(139,92,246,.1);color:#c4b5fd;}",
    ".c-lock{border-color:rgba(239,68,68,.4);background:rgba(239,68,68,.1);color:#fca5a5;}",
    ".c-release{border-color:rgba(34,197,94,.4);background:rgba(34,197,94,.1);color:#86efac;}",
    ".c-in:hover,.c-out:hover,.c-open:hover,.c-lock:hover,.c-release:hover{background:rgba(255,255,255,.14);color:#fff;}",

    /* analysis bits */
    ".ai-sect{margin-bottom:11px;}",
    ".ai-stitle{font-size:9.5px;text-transform:uppercase;letter-spacing:.07em;font-weight:700;margin-bottom:5px;opacity:.55;}",
    ".ai-bul{font-size:11px;color:#cbd5e1;line-height:1.7;padding-left:11px;position:relative;margin-bottom:3px;}",
    ".ai-bul::before{content:'•';position:absolute;left:0;color:#818cf8;}",
    ".ai-hl{background:rgba(251,191,36,.1);border-left:3px solid #f59e0b;padding:6px 9px;border-radius:6px;font-size:11px;color:#fde68a;line-height:1.6;}",
    ".ai-blk{background:rgba(239,68,68,.1);border-left:3px solid #ef4444;padding:6px 9px;border-radius:6px;font-size:11px;color:#fca5a5;line-height:1.6;}",
    ".ai-sug{background:rgba(99,102,241,.1);border:1px dashed rgba(99,102,241,.3);padding:6px 9px;border-radius:7px;font-size:10.5px;color:#a5b4fc;margin-bottom:5px;}",

    /* narration footer */
    "#aiNarr{border-top:1px solid rgba(255,255,255,.06);padding:7px 11px;font-size:10.5px;",
    "color:rgba(255,255,255,.42);font-style:italic;flex-shrink:0;min-height:34px;",
    "display:flex;align-items:center;gap:5px;background:rgba(0,0,0,.14);}",

    /* legend */
    "#aiLeg{display:flex;gap:10px;padding:6px 11px;border-top:1px solid rgba(255,255,255,.06);flex-shrink:0;font-size:9.5px;color:rgba(255,255,255,.4);}",
    ".ai-dot{width:8px;height:8px;border-radius:50%;display:inline-block;margin-right:3px;vertical-align:middle;}",

    /* spinner */
    ".ai-spin{width:12px;height:12px;border-radius:50%;border:2px solid rgba(129,140,248,.3);border-top-color:#818cf8;animation:aiRot .7s linear infinite;flex-shrink:0;}",
    "@keyframes aiRot{to{transform:rotate(360deg)}}",
  ].join("");
  document.head.appendChild(style);

  /* ── DOM ── */
  const sb = document.createElement("div");
  sb.id = "aiSidebar";
  sb.innerHTML =
    '<div id="aiHdr">' +
      '<div id="aiHdrIcon">\uD83E\uDD16</div>' +
      '<div id="aiHdrTxt">' +
        '<div id="aiHdrTitle">AI Calculus Guide</div>' +
        '<div id="aiStatTxt"><span id="aiStatDot"></span><span id="aiStatLbl">Ready</span></div>' +
      '</div>' +
      '<button id="aiColBtn" title="Collapse">\u25C0</button>' +
    '</div>' +
    '<div id="aiPanelBody">' +
      '<div id="aiVoiceRow">' +
        '<label>\uD83D\uDD0A Voice narration</label>' +
        '<button id="aiRespeakBtn">Re-speak</button>' +
        '<button id="aiVoiceBtn" class="on"></button>' +
      '</div>' +
      '<div class="ai-tabs">' +
        '<div class="ai-tab on" data-p="Ops">\u2705 Ops</div>' +
        '<div class="ai-tab" data-p="Analysis">\uD83E\uDDE0 AI</div>' +
        '<div class="ai-tab" data-p="Tips">\uD83D\uDCA1 Tips</div>' +
      '</div>' +
      '<div class="ai-pane on" id="aiPaneOps"><div style="color:rgba(255,255,255,.3);font-size:11px;font-style:italic;padding:6px 0">Run a step to see valid ops.</div></div>' +
      '<div class="ai-pane" id="aiPaneAnalysis"><div style="color:rgba(255,255,255,.3);font-size:11px;font-style:italic;padding:6px 0">Run a step for AI analysis.</div></div>' +
      '<div class="ai-pane" id="aiPaneTips"><div style="color:rgba(255,255,255,.3);font-size:11px;font-style:italic;padding:6px 0">AI suggestions will appear here.</div></div>' +
      '<div id="aiNarr"><span style="font-size:13px">\uD83D\uDDE3\uFE0F</span><span id="aiNarrTxt">Waiting\u2026</span></div>' +
      '<div id="aiLeg">' +
        '<span><span class="ai-dot" style="background:#22c55e"></span>Active</span>' +
        '<span><span class="ai-dot" style="background:#f87171"></span>Idle</span>' +
        '<span><span class="ai-dot" style="background:#ef4444"></span>Blocked</span>' +
      '</div>' +
    '</div>';

  const main = document.querySelector(".main-container");
  if (main) { main.style.gap = "0"; main.appendChild(sb); }
  else { (document.getElementById("visualizationContainer") || document.body).appendChild(sb); }

  /* ── events ── */
  let _lastNarr = "";
  window._aiSetNarr = function(t){ _lastNarr = t; };

  document.getElementById("aiColBtn").addEventListener("click", function(e){
    e.stopPropagation();
    sb.classList.toggle("ai-col");
    document.getElementById("aiColBtn").textContent = sb.classList.contains("ai-col") ? "\u25B6" : "\u25C0";
  });
  document.getElementById("aiHdr").addEventListener("click", function(){
    sb.classList.toggle("ai-col");
    document.getElementById("aiColBtn").textContent = sb.classList.contains("ai-col") ? "\u25B6" : "\u25C0";
  });
  document.getElementById("aiVoiceBtn").addEventListener("click", function(e){
    e.stopPropagation();
    window.aiSpeakEnabled = !window.aiSpeakEnabled;
    this.classList.toggle("on", window.aiSpeakEnabled);
    if (!window.aiSpeakEnabled) AISpeech.stop();
    showEnhancedNotification("Voice " + (window.aiSpeakEnabled?"On":"Off"),
      window.aiSpeakEnabled ? "Narration enabled" : "Narration muted", "info");
  });
  document.getElementById("aiRespeakBtn").addEventListener("click", function(e){
    e.stopPropagation(); if (_lastNarr) AISpeech.speak(_lastNarr);
  });
  document.querySelectorAll(".ai-tab").forEach(function(tab){
    tab.addEventListener("click", function(e){
      e.stopPropagation();
      document.querySelectorAll(".ai-tab").forEach(function(t){ t.classList.remove("on"); });
      document.querySelectorAll(".ai-pane").forEach(function(p){ p.classList.remove("on"); });
      tab.classList.add("on");
      var pane = document.getElementById("aiPane" + tab.dataset.p);
      if (pane) pane.classList.add("on");
    });
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// 9.  RENDER HELPERS
// ─────────────────────────────────────────────────────────────────────────────
var _emojiMap = { in:"\u2192", out:"\u2190", open:"\uD83D\uDCA5", lock:"\uD83D\uDD12",
  release:"\uD83D\uDD13", addProcess:"\u2699\uFE0F", create:"\u2728",
  disconnect:"\uD83D\uDCF4", reconnect:"\uD83D\uDCF6", recall:"\u21A9\uFE0F" };

function setAIStatus(state) {
  var dot = document.getElementById("aiStatDot"), lbl = document.getElementById("aiStatLbl");
  if (!dot) return;
  if (state === "thinking") { dot.style.background="#f59e0b"; lbl.textContent="Thinking\u2026"; }
  else                      { dot.style.background="#22c55e"; lbl.textContent="Ready"; }
}

function renderPanel(aiData, ops) {
  /* ops pane */
  var opsPane = document.getElementById("aiPaneOps");
  if (opsPane) {
    if (!ops.length) {
      opsPane.innerHTML = '<div style="color:rgba(255,255,255,.3);font-size:11px;font-style:italic;padding:6px 0">No valid ops right now.</div>';
    } else {
      var chips = ops.slice(0,22).map(function(o){
        return '<span class="ai-chip c-' + o.op + '" title="' + o.desc + '" onclick="aiQuickRun(\'' +
          o.op + "','" + o.target + "','" + (o.value||"") + '\')">' +
          (_emojiMap[o.op]||"\u2022") + " " + o.label + "</span>";
      }).join("");
      opsPane.innerHTML = '<div style="font-size:9.5px;color:rgba(255,255,255,.32);margin-bottom:6px;">' +
        ops.length + " valid op" + (ops.length!==1?"s":"") + " \u2014 click to execute</div>" +
        '<div class="ai-grid">' + chips + "</div>" +
        (ops.length>22 ? '<div style="font-size:9.5px;color:rgba(255,255,255,.28);margin-top:4px;">+' + (ops.length-22) + " more\u2026</div>" : "");
    }
  }

  /* analysis pane */
  var anaPane = document.getElementById("aiPaneAnalysis");
  if (anaPane) {
    if (!aiData) {
      anaPane.innerHTML = '<div style="display:flex;align-items:center;gap:8px;color:#818cf8;"><div class="ai-spin"></div><span style="font-size:11px">Analyzing\u2026</span></div>';
    } else {
      var h = "";
      if (aiData.highlight) h += '<div class="ai-sect"><div class="ai-hl">\uD83D\uDCA1 ' + aiData.highlight + '</div></div>';
      if (aiData.analysis && aiData.analysis.length)
        h += '<div class="ai-sect"><div class="ai-stitle" style="color:#818cf8">Analysis</div>' +
          aiData.analysis.map(function(b){ return '<div class="ai-bul">' + b + '</div>'; }).join("") + '</div>';
      if (aiData.blocked && aiData.blocked.trim())
        h += '<div class="ai-sect"><div class="ai-blk">\uD83D\uDEAB ' + aiData.blocked + '</div></div>';
      if (!h) h = '<div style="color:rgba(255,255,255,.3);font-size:11px;font-style:italic;padding:6px 0">Nothing to report.</div>';
      anaPane.innerHTML = h;
    }
  }

  /* tips pane */
  var tipsPane = document.getElementById("aiPaneTips");
  if (tipsPane) {
    if (!aiData || !aiData.suggestions || !aiData.suggestions.length) {
      tipsPane.innerHTML = '<div style="color:rgba(255,255,255,.3);font-size:11px;font-style:italic;padding:6px 0">No tips yet.</div>';
    } else {
      tipsPane.innerHTML = aiData.suggestions.map(function(s){
        return '<div class="ai-sug">\uD83D\uDCAC ' + s + '</div>';
      }).join("");
    }
  }

  /* narration */
  if (aiData && aiData.narration) {
    var nt = document.getElementById("aiNarrTxt");
    if (nt) nt.textContent = aiData.narration;
    if (window._aiSetNarr) window._aiSetNarr(aiData.narration);
  }
}

// quick chip execution
function aiQuickRun(operation, target, value) {
  if (!target) return;
  var ambient = findAmbient(target);
  if (!ambient) { showEnhancedNotification("Error", '"' + target + '" not found.', "error"); return; }
  var result = false;
  switch(operation) {
    case "in":      if (value && hasCapability(target, value, "in"))   result = ambient.in(value);   break;
    case "out":     if (value && hasCapability(target, value, "out"))  result = ambient.out(value);  break;
    case "open":    if (value && hasCapability(target, value, "open")) result = ambient.open(value); break;
    case "lock":    ambient.lock();    result = true; break;
    case "release": ambient.release(); result = true; break;
    case "addProcess": {
      var nm = prompt('Process name for "' + target + '":', "P_" + target);
      if (!nm) return;
      var p = new Process(nm, ambient); ambient.addProcess(p); result = true; break;
    }
    default: break;
  }
  if (result) {
    history.push({ operation:operation, target:target, value:value, index:history.length, success:true, blocked:false });
    visualize(); updateHistory(); updateThreadVisualization();
    showEnhancedNotification("Quick Op", operation + "(" + target + (value ? ", "+value : "") + ")", "success");
  } else {
    showEnhancedNotification("Blocked", operation + "(" + target + ") is blocked.", "error");
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 10.  CENTRAL ACTION HOOK
// ─────────────────────────────────────────────────────────────────────────────
function onAction(instr) {
  AISpeech.speak(speechFor(instr));

  /* show ops immediately, mark analysis loading */
  renderPanel(null, localOps());

  /* auto-switch to Ops tab */
  document.querySelectorAll(".ai-tab").forEach(function(t){ t.classList.remove("on"); });
  document.querySelectorAll(".ai-pane").forEach(function(p){ p.classList.remove("on"); });
  var ot = document.querySelector(".ai-tab[data-p='Ops']");
  if (ot) ot.classList.add("on");
  var op = document.getElementById("aiPaneOps");
  if (op) op.classList.add("on");

  fetchAI(instr);
}

// ─────────────────────────────────────────────────────────────────────────────
// 11.  MONKEY-PATCHES
// ─────────────────────────────────────────────────────────────────────────────

// Guard: when nextStep is running, suppress inner patches so we don't double-speak.
// nextStep already reads the final history entry and fires onAction once.
// applyOperation / applyCreateOperation / addProcess are only allowed to fire
// onAction when called DIRECTLY from a context menu (not from inside nextStep).
var _inNextStep = false;

function patchSimulator() {

  /* nextStep — sole trigger for JSON-driven steps */
  var _ns = window.nextStep;
  window.nextStep = function() {
    var prev = history.length;
    _inNextStep = true;
    try { _ns.apply(this, arguments); } finally { _inNextStep = false; }
    var e = history[history.length - 1];
    if (e && history.length > prev) onAction(e);
  };

  /* applyOperation — only fires when called directly from context menu
     (lock, release, in, out, open, disconnect, reconnect, recall) */
  var _ao = window.applyOperation;
  window.applyOperation = function(operation, target, value) {
    var result  = _ao.apply(this, arguments);
    if (!_inNextStep) {
      var ambient = findAmbient(target);
      onAction({ operation:operation, target:target, value:value,
        success: result === true,
        blocked: result === false && !!(ambient && ambient.isBlocked) });
    }
    return result;
  };

  /* applyCreateOperation — only fires when called directly from context menu */
  var _ac = window.applyCreateOperation;
  window.applyCreateOperation = function(name, parentName, type, itinerary, originator) {
    var result = _ac.apply(this, arguments);
    if (result && !_inNextStep) {
      onAction({ operation:"create", target:name, value:parentName,
        type:type||"Ambient", success:true, blocked:false });
    }
    return result;
  };

  /* Ambient.prototype.addProcess — only fires for direct context-menu "Add Process"
     (not during nextStep, not during agent constructor setup) */
  var _ap = Ambient.prototype.addProcess;
  Ambient.prototype.addProcess = function(proc) {
    _ap.call(this, proc);
    if (window._aiReady && !_inNextStep) {
      onAction({ operation:"addProcess", target:this.name,
        value:proc.name, success:true, blocked:false });
    }
  };

  /* executeTargetedOperation — "Open Ambient" menu item
     (never called from inside nextStep, so no guard needed) */
  if (typeof window.executeTargetedOperation === "function") {
    var _et = window.executeTargetedOperation;
    window.executeTargetedOperation = function(op, caller, tgt) {
      var r = _et.apply(this, arguments);
      if (!_inNextStep) {
        onAction({ operation:op, target:caller, value:tgt, success:r!==false, blocked:false });
      }
      return r;
    };
  }

  /* drag-and-drop in/out — these are never inside nextStep */
  if (typeof window.handleInOperation === "function") {
    var _hi = window.handleInOperation;
    window.handleInOperation = function(dn, tn, x, y) {
      var prev = history.length;
      _hi.apply(this, arguments);
      var e = history[history.length-1];
      if (history.length > prev && e) onAction(e);
    };
  }
  if (typeof window.handleOutOperation === "function") {
    var _ho = window.handleOutOperation;
    window.handleOutOperation = function(dn, pn, x, y) {
      var prev = history.length;
      _ho.apply(this, arguments);
      var e = history[history.length-1];
      if (history.length > prev && e) onAction(e);
    };
  }

  /* resetSimulation */
  var _rs = window.resetSimulation;
  window.resetSimulation = function() {
    _rs.apply(this, arguments);
    AISpeech.stop();
    renderPanel({ analysis:[], highlight:"", blocked:"", suggestions:[], narration:"Simulation reset." }, localOps());
    AISpeech.speak("Simulation has been reset. The ambient tree is cleared and ready.");
  };

  window._aiReady = true;
}

// ─────────────────────────────────────────────────────────────────────────────
// 12.  BOOT
// ─────────────────────────────────────────────────────────────────────────────
function initAI() {
  buildPanel();
  patchVisualize();
  patchSimulator();
  /* trigger initial coloring after D3 first render */
  setTimeout(function(){ if(window.visualize) window.visualize(); }, 500);

  setTimeout(function() {
    AISpeech.speak(
      "Welcome to the Ambient Calculus Simulator. I am your AI guide. " +
      "I will narrate every operation and suggest valid next steps as you explore."
    );
  }, 1200);

  console.log("\uD83E\uDD16 AI Assistant ready");
}

if (document.readyState === "loading")
  document.addEventListener("DOMContentLoaded", function(){ setTimeout(initAI, 250); });
else
  setTimeout(initAI, 250);