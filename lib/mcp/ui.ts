/**
 * MCP Apps (experimental): an interactive card a supporting host (e.g. Claude)
 * renders for get_pipeline_summary. Hosts without MCP Apps support ignore the
 * resource and show the tool's text result instead.
 */
export const PIPELINE_UI_URI = "ui://j2j/pipeline-card.html";
export const MCP_APP_MIME = "text/html;profile=mcp-app";

export const PIPELINE_UI_HTML = `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>
:root{color-scheme:light dark;--ink:#2a1f2d;--muted:#6b6058;--line:#e7ddd6;--brand:#b83b6b;--chip:#f7eef0}
@media (prefers-color-scheme:dark){:root{--ink:#f3ecf4;--muted:#b3a9b9;--line:#3a2f3d;--brand:#e27aa3;--chip:#2a2030}}
body{margin:0;padding:12px;font:14px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif;color:var(--ink);background:transparent}
.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:12px}
.stat{border:1px solid var(--line);border-radius:12px;padding:8px;text-align:center}
.n{font-size:20px;font-weight:700;color:var(--brand)}.l{font-size:11px;color:var(--muted)}
h3{font-size:12px;text-transform:uppercase;letter-spacing:.05em;color:var(--muted);margin:8px 0 4px}
li{list-style:none;padding:8px 0;border-top:1px solid var(--line)}ul{margin:0;padding:0}
.k{font-size:10px;font-weight:700;text-transform:uppercase;background:var(--chip);border-radius:99px;padding:1px 7px;margin-right:6px;color:var(--muted)}
.r{font-size:12px;color:var(--muted)}
@media (max-width:420px){.stats{grid-template-columns:repeat(2,1fr)}}
</style></head><body><div id="root"><p class="r">Loading your pipeline…</p></div>
<script>
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const K={follow_up_due:"Follow up",interview_prep:"Prep",nudge:"Nudge",maybe_ghosted:"Quiet",wishlist:"Saved"};
function render(d){if(!d||!d.summary)return;const s=d.summary;
document.getElementById("root").innerHTML='<div class="stats">'+
[[s.active,"Active"],[s.appliedLast7Days,"This week"],[s.interviewsInFlight,"Interviews"],[Math.round(s.responseRate*100)+"%","Response"]]
.map(([n,l])=>'<div class="stat"><div class="n">'+esc(n)+'</div><div class="l">'+l+'</div></div>').join("")+'</div>'+
'<h3>Next up</h3><ul>'+((d.nextUp||[]).slice(0,8).map(i=>'<li><span class="k">'+esc(K[i.kind]||i.kind)+'</span><strong>'+esc(i.company)+'</strong> · '+esc(i.role)+'<div class="r">'+esc(i.reason)+'</div></li>').join("")||'<li class="r">Nothing due — nice.</li>')+'</ul>';}
let nextId=1;
window.addEventListener("message",e=>{const m=e.data;if(!m||m.jsonrpc!=="2.0")return;
if(m.method==="ui/notifications/tool-result")render(m.params&&(m.params.structuredContent||m.params));
if(m.method==="ui/notifications/tool-input"){}});
window.parent.postMessage({jsonrpc:"2.0",id:nextId++,method:"ui/initialize",params:{appInfo:{name:"j2j-pipeline",version:"1.0.0"},appCapabilities:{},protocolVersion:"2025-06-18"}},"*");
window.parent.postMessage({jsonrpc:"2.0",method:"ui/notifications/initialized",params:{}},"*");
</script></body></html>`;
