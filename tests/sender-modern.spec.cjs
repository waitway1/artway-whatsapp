const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {test,expect,_electron}=require('@playwright/test');
test('clears a campaign draft when paused before dispatch', async () => {
 const root = path.resolve(__dirname, '..');
 const data = fs.mkdtempSync(path.join(os.tmpdir(), 'artway-paused-draft-'));
 const app = await _electron.launch({
   executablePath: require('electron'), args: [root], cwd: root,
   env: {...process.env, ARTWAY_USER_DATA_DIR: data, ARTWAY_MOCK_BROWSER: '1', ARTWAY_SKIP_CDP: '1'},
 });
 try {
   const page = await app.firstWindow();
   await page.waitForLoadState('load');
   const result = await app.evaluate(async ({app, BrowserWindow}) => {
     const {pathToFileURL} = process.mainModule.require('node:url');
     const sender = process.mainModule.require(app.getAppPath() + '/electron/lib/whatsapp-sender.cjs');
     const contents = BrowserWindow.getAllWindows()[0].webContents;
     const row = {phone: '10000000001', message: 'Campaign draft'};
     const result = await sender.sendWhatsAppMessage(contents, row, () => {
       throw Object.assign(new Error('Paused'), {code: 'CAMPAIGN_STOPPED_BEFORE_DISPATCH'});
     }, {mockUrl: pathToFileURL(app.getAppPath() + '/electron/mock-send.html').href, readyTimeout: 2500});
     const chat = await sender.evaluate(contents, sender.inspectChat, row.phone);
     return {code: result.code, reason: result.reason, draft: chat.draft.trim(), sent: chat.ids.length};
   });
   expect(result).toEqual({code: 'CAMPAIGN_STOPPED_BEFORE_DISPATCH', reason: 'Paused', draft: '', sent: 0});
 } finally { await app.close(); }
});

test('recognizes current WhatsApp message ids and SVG receipts without counting incoming or old messages',async()=>{
 const root=path.resolve(__dirname,'..');const data=fs.mkdtempSync(path.join(os.tmpdir(),'artway-modern-'));
 const app=await _electron.launch({executablePath:require('electron'),args:[root],cwd:root,env:{...process.env,ARTWAY_USER_DATA_DIR:data,ARTWAY_MOCK_BROWSER:'1',ARTWAY_SKIP_CDP:'1'}});
 try{
 const page=await app.firstWindow();
 await page.setContent(`<div id="main"><header><button data-testid="conversation-info-header-button" id="header-1"></button><span data-testid="conversation-info-header-chat-title">Saved contact</span></header><footer><div contenteditable="true" role="textbox"></div></footer><div data-id="old"><span data-testid="tail-out"></span><span class="selectable-text">test</span><div data-testid="msg-meta"><svg><title>wds-ic-read</title></svg></div></div><div data-id="new"><span aria-label="你："></span><span class="selectable-text">test</span><div data-testid="msg-meta"><svg><title>wds-ic-sent</title></svg></div></div></div>`);
 const source=fs.readFileSync(path.join(root,'electron/lib/whatsapp-sender.cjs'),'utf8');
 const functionSource=source.slice(source.indexOf('function inspectChat'),source.indexOf('\nasync function evaluate'));
 const inspect=async(binding,before=['old'])=>page.evaluate(({source,binding,before})=>{const fn=new Function(`${source};return inspectChat;`)();return fn('10000000001','test',before,null,binding);},{source:functionSource,binding,before});
 const binding={phone:'10000000001',title:'Saved contact',headerId:'header-1'};
 expect((await inspect(binding)).messageId).toBe('new');expect((await inspect(binding)).verified).toBe(true);
 expect((await inspect(null)).verified).toBe(false);
 await page.locator('[data-id="new"] svg title').evaluate(n=>n.textContent='ic-clock');expect((await inspect(binding)).messageId).toBe('');
 await page.locator('[data-id="new"] svg title').evaluate(n=>n.textContent='wds-ic-delivered');expect((await inspect(binding)).messageId).toBe('new');
 await page.locator('[data-id="new"] svg title').evaluate(n=>n.textContent='');
 await page.locator('[data-id="new"] [data-testid="msg-meta"]').evaluate(n=>n.setAttribute('aria-label',' 已读 '));
 expect((await inspect(binding)).messageId).toBe('new');
 await page.locator('[data-testid="conversation-info-header-chat-title"]').evaluate(n=>n.textContent='Other contact');expect((await inspect(binding)).verified).toBe(false);
 }finally{await app.close();}
});

test('renames a contact when WhatsApp shows the legacy Mexican mobile prefix',async()=>{
 const root=path.resolve(__dirname,'..'),data=fs.mkdtempSync(path.join(os.tmpdir(),'artway-contact-sync-'));
 const app=await _electron.launch({executablePath:require('electron'),args:[root],cwd:root,env:{...process.env,ARTWAY_USER_DATA_DIR:data,ARTWAY_MOCK_BROWSER:'1',ARTWAY_SKIP_CDP:'1'}});
 try{
 const page=await app.firstWindow();await page.setContent(`<div id="main"><header><button data-testid="conversation-info-header-button" id="h">Info</button><span data-testid="conversation-info-header-chat-title">Old name</span></header><footer><div role="textbox" contenteditable="true"></div></footer></div><div data-testid="drawer-right" style="position:absolute;top:80px"><div>+52 1 55 0000 0000</div><button aria-label="编辑">Edit</button><div id="form" hidden><div data-testid="contact-first-name-input" contenteditable="true">Old name</div><div data-testid="contact-last-name-input" contenteditable="true">Surname</div><div role="button" data-testid="save-contact-btn">Save</div></div></div><script>document.querySelector('[aria-label="编辑"]').onclick=()=>document.querySelector('#form').hidden=false;document.querySelector('[data-testid="save-contact-btn"]').onclick=()=>{document.querySelector('[data-testid="conversation-info-header-chat-title"]').textContent=document.querySelector('[data-testid="contact-first-name-input"]').innerText.trim();document.querySelector('#form').remove();};</script>`);
 const result=await app.evaluate(async({app,BrowserWindow})=>{const sender=process.mainModule.require(app.getAppPath()+'/electron/lib/whatsapp-sender.cjs');return sender.syncContactName(BrowserWindow.getAllWindows()[0].webContents,'525500000000','Example 墨西哥',{phone:'525500000000',title:'Old name',headerId:'h'},3000);});
 expect(result.title).toBe('Example 墨西哥');
 }finally{await app.close();}
});

test('photo upload handles a missing chooser event without touching the sticker input', async () => {
  const root = path.resolve(__dirname, '..');
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'artway-photo-fallback-'));
  const photo = path.join(data, 'test.png');
  fs.writeFileSync(photo, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j4OcAAAAASUVORK5CYII=', 'base64'));
  const app = await _electron.launch({executablePath: require('electron'), args: [root], cwd: root, env: {...process.env, ARTWAY_USER_DATA_DIR: data, ARTWAY_MOCK_BROWSER: '1'}});
  try {
    const page = await app.firstWindow();
    await page.setContent(`
      <div id="main"><footer><button aria-label="附加">Attach</button></footer></div>
      <input id="sticker" type="file" accept="image/*" hidden>
      <div role="menu" hidden><button role="menuitem">照片和视频</button></div>
      <script>
        document.querySelector('footer button').onclick = () => document.querySelector('[role="menu"]').hidden = false;
        document.querySelector('[role="menuitem"]').onclick = () => {
          document.querySelector('[role="menu"]').hidden = true;
          const input = document.createElement('input');
          input.type = 'file'; input.multiple = true; input.accept = 'image/*,video/mp4'; input.hidden = true;
          input.onchange = () => {
            const button = document.createElement('button');
            button.setAttribute('aria-label', '发送');
            button.textContent = 'Photo preview';
            document.body.append(button);
          };
          document.body.append(input);
        };
      </script>`);
    await app.evaluate(async ({app, BrowserWindow}, file) => {
      const sender = process.mainModule.require(app.getAppPath() + '/electron/lib/whatsapp-sender.cjs');
      const contents = BrowserWindow.getAllWindows()[0].webContents;
      await sender.evaluate(contents, () => true);
      await sender.uploadAttachment(contents, {kind: 'image', name: 'test.png', path: file});
    }, photo);
    await expect(page.getByRole('button', {name: '发送'})).toBeVisible();
    expect(await page.locator('#sticker').evaluate(input => input.files.length)).toBe(0);
  } finally { await app.close(); }
});

