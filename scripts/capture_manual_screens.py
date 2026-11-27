import base64, json, os, time, requests, websocket

OUT='/home/ubuntu/gabinete/docs/manual-assets'
os.makedirs(OUT, exist_ok=True)
target=requests.get('http://127.0.0.1:9222/json').json()[0]
ws=websocket.create_connection(target['webSocketDebuggerUrl'])
seq=0
def call(method, params=None):
    global seq
    seq += 1
    ws.send(json.dumps({'id':seq,'method':method,'params':params or {}}))
    while True:
        msg=json.loads(ws.recv())
        if msg.get('id')==seq: return msg

def js(expression):
    return call('Runtime.evaluate', {'expression':expression, 'awaitPromise':True, 'returnByValue':True})
def shot(name):
    result=call('Page.captureScreenshot', {'format':'png','captureBeyondViewport':True})
    open(f'{OUT}/{name}.png','wb').write(base64.b64decode(result['result']['data']))

def click(label):
    js("[...document.querySelectorAll('button')].find(b=>b.textContent.trim().includes(%s))?.click()" % json.dumps(label))
    time.sleep(.35)

call('Emulation.setDeviceMetricsOverride', {'width':1440,'height':1000,'deviceScaleFactor':1,'mobile':False})
call('Page.navigate', {'url':'http://127.0.0.1:3001/'})
time.sleep(1)
# demo login
click('Entrar no sistema'); time.sleep(.7)
shot('01-inicio')
for label,name in [('Novo atendimento','02-novo-atendimento'),('Cidadãos','03-cidadaos'),('Demandas','04-demandas'),('Documentos','05-documentos'),('Central de disparos','06-central-disparos'),('Configurações','07-configuracoes')]:
    click(label); time.sleep(.5); shot(name)
ws.close()
print(OUT)
