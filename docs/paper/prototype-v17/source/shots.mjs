// Each shot: key, role (whose account), path, optional steps (JS run in the page; read-only: tabs, dialogs, look-ups with preview only).
export const ACCOUNTS = {
  admin: 'demo.aquino@alabang.sti.edu.ph', librarian: 'demo.galang@alabang.sti.edu.ph',
  staff: 'demo.marasigan.20230148@alabang.sti.edu.ph', patron: 'demo.bautista.20220271@alabang.sti.edu.ph',
};
// The paper never shows the evaluation log-in, so its block is hidden and the word "demo" is taken out of the sample records on screen.
export const MASK = String.raw`
  document.querySelectorAll('nextjs-portal,[data-sonner-toaster]').forEach(e=>e.remove());
  const q=[...document.querySelectorAll('span,p,div')].find(e=>e.children.length===0&&/quick demo access/i.test(e.textContent));
  if(q){let b=q;while(b.parentElement&&!/Super Admin/.test(b.textContent))b=b.parentElement;b.style.display='none';}
  const fix=t=>t.replace(/Demo Borrower/g,'Sample Borrower').replace(/DEMO\.BORROWER/g,'20240101').replace(/Lumina Demo Collection/g,'Lumina Collection').replace(/Synthetic catalog record for capstone evaluation\./g,'This is a sample catalog record.').replace(/Demo library update/g,'Library update')
    .replace(/This notice is part of the capstone evaluation dataset\./g,'This is a sample library notice.').replace(/\bDemo (?=[A-Z])/g,'').replace(/ \(demo\)/gi,'').replace(/DEMO-(STU|LIB|ADM|STF)/g,'LIB-$1').replace(/demo\./gi,'').replace(/\bdemo\b/gi,'sample');
  const w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);while(w.nextNode()){const n=w.currentNode;if(/demo|capstone evaluation/i.test(n.data))n.data=fix(n.data);}
  document.querySelectorAll('input,textarea').forEach(e=>{if(/demo/i.test(e.value))e.value=fix(e.value);});
`;
const V = String.raw`const vis=e=>e.offsetParent!==null||e.getClientRects().length;`;
const click = (t, nth = 0) => V + String.raw`const n=[...document.querySelectorAll('button,a,[role=tab],[role=menuitem],[role=switch]')].filter(e=>vis(e)&&((e.innerText||'').trim().replace(/\s+/g,' ')===${JSON.stringify(t)}||e.getAttribute('aria-label')===${JSON.stringify(t)}));if(!n[${nth}])throw new Error('no '+${JSON.stringify(t)});n[${nth}].click();`;
const href = re => String.raw`const a=[...document.querySelectorAll('a')].find(e=>${re}.test(e.getAttribute('href')||''));if(!a)throw new Error('no link');a.click();`;
const fill = (sel, v) => String.raw`const e=document.querySelector(${JSON.stringify(sel)});e.focus();Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(v)});e.dispatchEvent(new Event('input',{bubbles:true}));`;
const enter = sel => String.raw`document.querySelector(${JSON.stringify(sel)}).form.requestSubmit();`;
const dump = String.raw`return document.querySelector('main').innerText.replace(/\n+/g,' | ').slice(0,1500)`;
const links = String.raw`return [...document.querySelectorAll('main a')].map(a=>a.getAttribute('href')).join(' ').slice(0,600)+' ## '+[...document.querySelectorAll('main button')].map(b=>(b.innerText||b.ariaLabel||'').trim()).join(';').slice(0,900)`;
export const X = { click, href, fill, enter, dump, links };
const row = (n = 0) => String.raw`document.querySelectorAll('tbody tr')[${n}].click();`;
const into = s => String.raw`const e=[...document.querySelectorAll('h1,h2,h3,h4,p,span,div,label')].filter(x=>x.children.length<3&&x.innerText&&x.innerText.trim().toLowerCase()===${JSON.stringify(s.toLowerCase())}&&x.getClientRects().length).pop();if(!e)throw new Error('no text');e.scrollIntoView({block:'start'});`;
const page = String.raw`return location.pathname+' '+document.body.innerText.replace(/\n+/g,' | ').slice(400,2600)`;
export const SHOTS = [
  { key: 'login', role: null, path: '/' },
  { key: 'pdash', role: 'patron', path: '/dashboard' },
  { key: 'pdash2', role: 'patron', path: '/dashboard', steps: [into('Current Borrows')] },
  { key: 'catalog', role: 'patron', path: '/student-catalog' },
  { key: 'book', role: 'patron', path: '/student-catalog', steps: [String.raw`const t=[...document.querySelectorAll('h1,h2,h3,h4,p,a,button,span')].filter(e=>/^Cybersecurity Practice/.test((e.innerText||'').trim())).pop();(t.closest('button,a,[role=button],article')||t).click();`, String.raw`return location.pathname+' '+!!document.querySelector('[role=dialog]')`] },
  { key: 'myborrow', role: 'patron', path: '/history' },
  { key: 'myattend', role: 'patron', path: '/attendance' },
  { key: 'bell', role: 'patron', path: '/dashboard', steps: [String.raw`document.querySelector('header button[aria-label*=otification],button[aria-label*=otification]').click();`] },
  { key: 'notif', role: 'patron', path: '/notifications' },
  { key: 'profile', role: 'patron', path: '/profile' },
  { key: 'sdash', role: 'staff', path: '/dashboard' },
  { key: 'sinv', role: 'staff', path: '/inventory', steps: [click('Table')] },
  { key: 'adash', role: 'admin', path: '/dashboard' },
  { key: 'circ1', role: 'admin', path: '/circulation' },
  { key: 'circ3', role: 'admin', path: '/circulation', steps: [fill('#circulation-code', 'DEMO-STU-001'), click('Process'), fill('#circulation-code', 'ACC-00338'), click('Verify'), dump] },
  { key: 'ret', role: 'admin', path: '/circulation', steps: [click('Return'), fill('#circulation-code', 'ACC-00346'), click('Process'), dump] },
  { key: 'logs', role: 'admin', path: '/history?view=logs' },
  { key: 'settle', role: 'admin', path: '/history?view=logs', steps: [click('Settlements')] },
  { key: 'attend', role: 'admin', path: '/attendance?view=logs' },
  { key: 'inv', role: 'admin', path: '/inventory', steps: [click('Table')] },
  { key: 'copies', role: 'admin', path: '/inventory', steps: [click('Table'), row(1), page] },
  { key: 'addbook', role: 'admin', path: '/inventory/add' },
  { key: 'batch', role: 'admin', path: '/inventory', steps: [click('Batch Operations')] },
  { key: 'batch2', role: 'admin', path: '/inventory', steps: [click('Batch Operations'), click('Export Data')] },
  { key: 'users', role: 'admin', path: '/users' },
  { key: 'user', role: 'admin', path: '/users', steps: [String.raw`const a=[...document.querySelectorAll('main a[href^="/users/"]')].find(e=>/Marasigan/.test(e.closest('tr')?.innerText||e.innerText));a.click();`] },
  { key: 'perm', role: 'admin', path: '/users', steps: [String.raw`const a=[...document.querySelectorAll('main a[href^="/users/"]')].find(e=>/Marasigan/.test(e.closest('tr')?.innerText||e.innerText));a.click();`, click('Manage Assistant Permissions')] },
  { key: 'analytics', role: 'admin', path: '/analytics' },
  { key: 'analytics2', role: 'admin', path: '/analytics', steps: [into('Genre Popularity')] },
  { key: 'report', role: 'admin', path: '/analytics/reports' },
  { key: 'policies', role: 'admin', path: '/policies' },
  { key: 'broadcast', role: 'admin', path: '/policies', steps: [click('Broadcasts')] },
  { key: 'life', role: 'admin', path: '/policies', steps: [click('Lifecycle')] },
  { key: 'audit', role: 'admin', path: '/audit' },
  { key: 'l_dash', role: 'librarian', path: '/dashboard' },
  { key: 'l_circ', role: 'librarian', path: '/circulation', steps: [fill('#circulation-code', 'DEMO-STU-001'), click('Process'), fill('#circulation-code', 'ACC-00338'), click('Verify')] },
  { key: 'l_inv', role: 'librarian', path: '/inventory', steps: [click('Table')] },
  { key: 'l_users', role: 'librarian', path: '/users' },
  { key: 'l_user', role: 'librarian', path: '/users', steps: [String.raw`const a=[...document.querySelectorAll('main a[href^="/users/"]')].find(e=>/Bautista/.test(e.closest('tr')?.innerText||e.innerText));a.click();`] },
  { key: 'l_an', role: 'librarian', path: '/analytics' },
  { key: 'l_pol', role: 'librarian', path: '/policies' },
  { key: 'l_aud', role: 'librarian', path: '/audit' },
  { key: 's_circ', role: 'staff', path: '/circulation' },
  { key: 's_logs', role: 'staff', path: '/history?view=logs' },
  { key: 's_att', role: 'staff', path: '/attendance?view=logs' },
];
