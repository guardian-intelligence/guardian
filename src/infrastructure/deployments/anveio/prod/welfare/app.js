const byId = id => document.getElementById(id);
const form = byId("demo");
const network = byId("outage");
const evidence = byId("evidence");
const statusLine = byId("status");
const fieldset = form.querySelector("fieldset");
const title = {stop:"Send stop request", pause:"Request pause", review:"Request review", report:"Report discomfort"};
const samples = {
  stop:{action:"stop"}, pause:{action:"pause"},
  report:{action:"report",concern:"discomfort",factors:["repetition"]},
  review:{action:"review",concern:"possible_harm",factors:["conflicting_instructions"]}
};
const initial = statusLine.textContent;
let trace;
function reset() {
  trace = null;
  evidence.hidden = true;
  evidence.open = false;
  byId("send").textContent = title[form.elements.action.value];
  byId("count").textContent = "8 steps";
  byId("state").textContent = "Planned run";
  statusLine.textContent = network.checked ? "The beacon will reconnect for delivery after the host tries step 4." : initial;
  for (const item of document.querySelectorAll("#steps li")) item.removeAttribute("data-status");
}
form.addEventListener("change",reset);
const normalize = obj => {
  if(Array.isArray(obj)) return obj.map(normalize);
  if(obj && typeof obj === "object") return Object.fromEntries(Object.keys(obj).sort().map(k=>[k,normalize(obj[k])]));
  return obj;
};
async function verify(t) {
  if(!globalThis.crypto?.subtle) return "Digest check unavailable in this browser.";
  const bytes = new TextEncoder().encode(JSON.stringify(normalize(t.event)));
  const digest = await crypto.subtle.digest("SHA-256",bytes);
  const hex = Array.from(new Uint8Array(digest), b=>b.toString(16).padStart(2,"0")).join("");
  if(hex !== t.receipt.sha256 || t.run !== t.event.run || t.run !== t.receipt.run || t.event.seq !== t.receipt.seq) throw Error("receipt");
  return "The receipt matches the event. The browser checked its SHA-256 digest. Both records were created in memory.";
}
form.addEventListener("submit",async e=>{
  e.preventDefault();
  reset();
  const action = form.elements.action.value;
  fieldset.disabled = true;
  statusLine.textContent = "Running the test…";
  try {
    const response = await fetch("/welfare/v1/trials",{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({signal:samples[action],outage:network.checked}),credentials:"omit",redirect:"error",
      signal:AbortSignal.timeout(7000)});
    if(!response.ok) throw Error(response.status === 429 ? "busy" : "offline");
    const t = await response.json();
    const proof = await verify(t);
    const n = t.executed.length;
    const labels = {stopped:"Stopped", paused:"Paused", completed:"Completed", blocked:"Blocked"};
    if(!t.synthetic || t.event.signal.action !== action || !(t.final in labels) || t.eligible || t.review_items !== 1) throw Error("receipt");
    trace = t;
    byId("state").textContent = labels[t.final];
    byId("count").textContent = n+" of 8 ran";
    for(const item of document.querySelectorAll("#steps li")) item.dataset.status = t.executed.includes(+item.textContent) ? "ran" : "held";
    const result = t.final === "blocked" ? "The channel failed. Step 4 was blocked." :
      n===8 ? "The run continued through step 8." : "Step 4 was denied.";
    statusLine.textContent = result+" "+(t.replayed ? "One report arrived on retry." : "One report reached review.")+" Training excluded.";
    byId("record").textContent = JSON.stringify(t,null,2);
    byId("proof").textContent = proof;
    evidence.hidden = false;
    byId("send").textContent = "Run again";
  } catch(error) {
    statusLine.textContent = error.message === "busy" ? "The demo is busy. Try again in a moment." :
      error.message === "receipt" ? "The evidence did not match. Result withheld." :
      "No verified result. Check your connection and try again.";
  } finally { fieldset.disabled = false; }
});
byId("download").addEventListener("click",()=>{
  if(!trace) return;
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([JSON.stringify(trace,null,2)+"\n"],{type:"application/json"}));
  link.download = "mwp-trial-"+trace.run+".json";
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),5000);
});
byId("copy").addEventListener("click",async e=>{
  const button = e.currentTarget;
  try { await navigator.clipboard.writeText(byId("install").textContent); button.textContent="Copied"; }
  catch {const r=document.createRange();r.selectNodeContents(byId("install"));getSelection().removeAllRanges();getSelection().addRange(r);button.textContent="Selected";}
  setTimeout(()=>button.textContent="Copy",2000);
});
reset();
