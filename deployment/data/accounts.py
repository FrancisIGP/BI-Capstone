"""GDPeso account service (development SQLite adapter; explicit production configuration)."""
import base64, binascii, re, os, sqlite3, secrets, hashlib, json, time
from pathlib import Path
from flask import Flask, request, jsonify, make_response
from argon2 import PasswordHasher
from argon2.exceptions import VerificationError
app=Flask(__name__)
app.config['MAX_CONTENT_LENGTH']=12000000
ph=PasswordHasher()
IS_PRODUCTION=os.environ.get('GDPESO_ENV')=='production'
if IS_PRODUCTION and not os.environ.get('GDPESO_ACCOUNTS_DB'):
    raise RuntimeError('GDPESO_ACCOUNTS_DB is required in production')
path=Path(os.environ.get('GDPESO_ACCOUNTS_DB', str(Path(__file__).resolve().parents[2]/'.local-username-accounts.sqlite3')))
if IS_PRODUCTION:
    raw_origins=os.environ.get('GDPESO_ALLOWED_ORIGINS', '')
    ALLOWED_ORIGINS=frozenset(o.strip() for o in raw_origins.split(',') if o.strip())
    if not ALLOWED_ORIGINS or any(not o.startswith('https://') for o in ALLOWED_ORIGINS):
        raise RuntimeError('GDPESO_ALLOWED_ORIGINS must list explicit HTTPS origins in production')
else:
    ALLOWED_ORIGINS=frozenset(('http://localhost:5173','http://127.0.0.1:5173'))
def db():
    c=sqlite3.connect(path); c.row_factory=sqlite3.Row; c.execute('PRAGMA foreign_keys=ON'); return c
with db() as c:
    c.executescript('CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL,password TEXT NOT NULL); CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,user_id INTEGER REFERENCES users(id),expires INTEGER); CREATE TABLE IF NOT EXISTS analyses(id INTEGER PRIMARY KEY,user_id INTEGER REFERENCES users(id),title TEXT,config TEXT,notes TEXT);')
with db() as c:
    c.execute('CREATE TABLE IF NOT EXISTS avatars(user_id INTEGER PRIMARY KEY REFERENCES users(id), image TEXT NOT NULL)')
@app.post('/api/auth/avatar')
def avatar():
    u=user()
    if not u: return jsonify(error='Sign in required'),401
    d=request.get_json(); image=d.get('image')
    if image is not None:
        if not isinstance(image,str) or not image.startswith('data:image/jpeg;base64,') or len(image)>200000: return jsonify(error='Invalid profile image'),400
        try: raw=base64.b64decode(image.split(',',1)[1],validate=True)
        except (ValueError,binascii.Error): return jsonify(error='Invalid image'),400
        if not raw.startswith(b'\xff\xd8\xff') or not raw.endswith(b'\xff\xd9'): return jsonify(error='Invalid JPEG'),400
    with db() as c:
        if image is None: c.execute('DELETE FROM avatars WHERE user_id=?',(u['id'],))
        else: c.execute('INSERT INTO avatars VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET image=excluded.image',(u['id'],image))
    return jsonify(ok=True)
def token(): return hashlib.sha256(request.cookies.get('gdpeso_session','').encode()).hexdigest()
def user():
    with db() as c: return c.execute('SELECT u.id,u.username,u.role,a.image AS avatar FROM users u LEFT JOIN avatars a ON a.user_id=u.id JOIN sessions s ON u.id=s.user_id WHERE s.token=? AND s.expires>? AND u.suspended=0',(token(),int(time.time()))).fetchone()
@app.before_request
def guard():
    if request.method in ('GET', 'HEAD', 'OPTIONS'):
        return None
    if request.headers.get('Origin') not in ALLOWED_ORIGINS:
        return jsonify(error='Invalid request origin'),403
    # Bodyless DELETE requests should not be required to advertise JSON.
    if request.method in ('POST', 'PUT', 'PATCH') and not request.is_json:
        return jsonify(error='JSON content type required'),415
@app.post('/api/auth/register')
def register():
    d=request.get_json(); username=str(d.get('username','')).strip().lower(); pw=str(d.get('password',''))
    if not re.fullmatch(r'[a-z0-9_]{3,32}',username) or not 12<=len(pw)<=128: return jsonify(error='Use a username of 3–32 letters, numbers or underscores and a password of 12–128 characters'),400
    try:
        with db() as c: c.execute('INSERT INTO users(username,password,created_at) VALUES(?,?,?)',(username,ph.hash(pw),int(time.time())))
    except sqlite3.IntegrityError: return jsonify(error='Account could not be created'),409
    return jsonify(ok=True),201
@app.post('/api/auth/login')
def login():
    d=request.get_json()
    with db() as c:
        u=c.execute('SELECT * FROM users WHERE username=?',(str(d.get('username','')).strip().lower(),)).fetchone()
        try: valid=u and ph.verify(u['password'],str(d.get('password','')))
        except VerificationError: valid=False
        if not valid or u['suspended']: return jsonify(error='Invalid credentials'),401
        c.execute('UPDATE users SET last_login=? WHERE id=?',(int(time.time()),u['id'])); raw=secrets.token_urlsafe(32); c.execute('DELETE FROM sessions WHERE expires<=? OR token=?',(int(time.time()),token())); c.execute('INSERT INTO sessions VALUES(?,?,?)',(hashlib.sha256(raw.encode()).hexdigest(),u['id'],int(time.time())+86400))
    r=make_response(jsonify(ok=True)); r.set_cookie('gdpeso_session',raw,httponly=True,secure=IS_PRODUCTION,samesite='Lax',max_age=86400); return r
@app.get('/api/auth/me')
def me():
    u=user(); return jsonify(user=dict(u) if u else None)
@app.post('/api/auth/logout')
def logout():
    with db() as c: c.execute('DELETE FROM sessions WHERE token=?',(token(),))
    r=make_response(jsonify(ok=True)); r.delete_cookie('gdpeso_session',secure=IS_PRODUCTION,samesite='Lax'); return r
@app.route('/api/saved-analyses',methods=['GET','POST'])
def analyses():
    u=user()
    if not u: return jsonify(error='Sign in required'),401
    with db() as c:
        if request.method=='GET': return jsonify([dict(r) for r in c.execute('SELECT id,title,config,notes FROM analyses WHERE user_id=? ORDER BY id DESC',(u['id'],))])
        d=request.get_json(); title=str(d.get('title','')).strip(); config=d.get('config'); notes=str(d.get('notes',''))
        if not title or len(title)>160 or not isinstance(config,dict) or len(notes)>4000: return jsonify(error='Invalid analysis'),400
        c.execute('INSERT INTO analyses(user_id,title,config,notes) VALUES(?,?,?,?)',(u['id'],title,json.dumps(config),notes))
        if u['role']!='admin': record_engagement(c,'save','bookmark' if config.get('kind')=='metric' else 'chart')
        return jsonify(ok=True),201
@app.delete('/api/saved-analyses/<int:id>')
def remove(id):
    u=user()
    if not u: return jsonify(error='Sign in required'),401
    with db() as c: c.execute('DELETE FROM analyses WHERE id=? AND user_id=?',(id,u['id']))
    return jsonify(ok=True)
# Additive local migration.
with db() as c:
    cols={r['name'] for r in c.execute('PRAGMA table_info(users)')}
    for name,definition in [('role',"TEXT NOT NULL DEFAULT 'member'"),('suspended','INTEGER NOT NULL DEFAULT 0'),('created_at','INTEGER'),('last_login','INTEGER')]:
        if name not in cols: c.execute(f'ALTER TABLE users ADD COLUMN {name} {definition}')
    c.execute('CREATE TABLE IF NOT EXISTS usage_events(day TEXT, event TEXT, detail TEXT, count INTEGER NOT NULL, PRIMARY KEY(day,event,detail))')

from functools import wraps
from datetime import date, datetime, timedelta, timezone
import math
DATA=Path(os.environ.get('GDPESO_DATA_DIR', str(Path(__file__).resolve().parents[2]/'public'/'data')))
GROUPS=('national','regional','cpi','household','expenditure','worldbank')
def admin_only(fn):
    @wraps(fn)
    def wrapped(*a,**kw):
        u=user()
        if not u or u['role']!='admin': return jsonify(error='Administrator access required'),403
        return fn(*a,**kw)
    return wrapped
# New tracking is separate from legacy counters; no retroactive visitor estimates.
with db() as c:
    c.execute('CREATE TABLE IF NOT EXISTS engagement(day TEXT,event TEXT,detail TEXT,count INTEGER NOT NULL,PRIMARY KEY(day,event,detail))')
    c.execute('CREATE TABLE IF NOT EXISTS engagement_visitors(day TEXT,visitor TEXT,PRIMARY KEY(day,visitor))')
def engagement_day():
    return datetime.now(timezone(timedelta(hours=8))).date().isoformat()
def record_engagement(c,e,detail):
    c.execute('INSERT INTO engagement VALUES(?,?,?,1) ON CONFLICT(day,event,detail) DO UPDATE SET count=count+1',(engagement_day(),e,detail))
@app.post('/api/admin-event')
def event():
    d=request.get_json(silent=True)
    if not isinstance(d,dict): return jsonify(error='Invalid event'),400
    e=d.get('event'); detail=d.get('detail','')
    allowed={'page':('overview','gdp','sectors','regions','purchasing','about','personal'),'export':GROUPS,'csv':GROUPS,'png':('chart',),'calculator':('peso',),'comparison':('regional',)}
    if not isinstance(e,str) or not isinstance(detail,str) or e not in allowed or detail not in allowed[e]: return jsonify(error='Invalid event'),400
    u=user()
    if u and u['role']=='admin': return jsonify(ok=True)
    if e in ('export','csv','png') and not u: return jsonify(error='Sign in required'),401
    visitor=request.cookies.get('gdpeso_visitor','')
    if not re.fullmatch(r'[a-f0-9]{32}',visitor): visitor=secrets.token_hex(16)
    with db() as c:
        record_engagement(c,e,detail)
        if e=='page': c.execute('INSERT OR IGNORE INTO engagement_visitors VALUES(?,?)',(engagement_day(),hashlib.sha256(visitor.encode()).hexdigest()))
    r=make_response(jsonify(ok=True)); r.set_cookie('gdpeso_visitor',visitor,httponly=True,secure=IS_PRODUCTION,samesite='Lax',max_age=86400*90); return r
@app.get('/api/admin/engagement')
@admin_only
def engagement():
    window=request.args.get('window','7')
    if window not in ('1','7','30','all'): return jsonify(error='Invalid period'),400
    today=date.fromisoformat(engagement_day()); start='0000-00-00' if window=='all' else (today-timedelta(days=int(window)-1)).isoformat()
    with db() as c:
        events=[dict(r) for r in c.execute('SELECT event,detail,sum(count) AS count FROM engagement WHERE day>=? AND day<=? GROUP BY event,detail ORDER BY count DESC',(start,today.isoformat()))]
        visitors=c.execute('SELECT count(DISTINCT visitor) FROM engagement_visitors WHERE day>=? AND day<=?',(start,today.isoformat())).fetchone()[0]
        daily=[dict(r) for r in c.execute("SELECT day,sum(count) AS count FROM engagement WHERE event='page' AND day>=? AND day<=? GROUP BY day ORDER BY day",(start,today.isoformat()))]
        legacy=c.execute("SELECT coalesce(sum(count),0) FROM usage_events WHERE event='page'").fetchone()[0]
    return jsonify(events=events,visitors=visitors,daily=daily,legacy=legacy)
@app.get('/api/admin/overview')
@admin_only
def overview():
    with db() as c:
        return jsonify(users=c.execute('SELECT count(*) FROM users').fetchone()[0],saved=c.execute('SELECT count(*) FROM analyses').fetchone()[0],events=[dict(r) for r in c.execute('SELECT event,detail,sum(count) AS count FROM engagement GROUP BY event,detail ORDER BY count DESC')],datasets=sum((DATA/(g+'.json')).exists() for g in GROUPS))
@app.get('/api/admin/users')
@admin_only
def users():
    with db() as c: return jsonify([dict(r) for r in c.execute('SELECT id,username,role,suspended,created_at,last_login FROM users ORDER BY username')])
@app.post('/api/admin/users/<int:uid>')
@admin_only
def manage(uid):
    d=request.get_json() or {}; action=d.get('action')
    with db() as c:
        target=c.execute('SELECT role FROM users WHERE id=?',(uid,)).fetchone()
        if not target or target['role']=='admin': return jsonify(error='Cannot modify administrator accounts here'),400
        if action in ('suspend','reactivate'): c.execute('UPDATE users SET suspended=? WHERE id=?',(int(action=='suspend'),uid))
        elif action=='reset':
            pw=d.get('password','')
            if not isinstance(pw,str) or not 12<=len(pw)<=128: return jsonify(error='Password must be 12–128 characters'),400
            c.execute('UPDATE users SET password=? WHERE id=?',(ph.hash(pw),uid))
        elif action=='delete':
            for table in ('avatars','analyses','sessions'): c.execute(f'DELETE FROM {table} WHERE user_id=?',(uid,))
            c.execute('DELETE FROM users WHERE id=?',(uid,))
        else: return jsonify(error='Invalid action'),400
        c.execute('DELETE FROM sessions WHERE user_id=?',(uid,))
    return jsonify(ok=True)
@app.get('/api/admin/datasets')
@admin_only
def datasets():
    result=[]
    for g in GROUPS:
        f=DATA/(g+'.json')
        try:
            tables=json.loads(f.read_text()); rows=[r for t in tables for r in t['rows']]; result.append(dict(group=g,tables=len(tables),rows=len(rows),sources=sorted({t['source'] for t in tables}),periods=sorted({r['period'] for r in rows})))
        except (OSError,ValueError,KeyError,TypeError): result.append(dict(group=g,error='Missing or invalid dataset'))
    return jsonify(result)
@app.post('/api/admin/datasets/<group>')
@admin_only
def update_dataset(group):
    if IS_PRODUCTION: return jsonify(error='Production dataset editing is disabled until a published-data update workflow exists'),403
    if group not in GROUPS: return jsonify(error='Unknown dataset'),404
    tables=request.get_json(); f=DATA/(group+'.json')
    try:
        old=json.loads(f.read_text()); expected={t['id']:t for t in old}
        assert isinstance(tables,list) and len(tables)==len(expected) and {t['id'] for t in tables}==set(expected)
        for t in tables:
            assert all(isinstance(t[k],str) and t[k].strip() for k in ('id','title','unit','source','sheet')) and t['unit']==expected[t['id']]['unit']
            assert isinstance(t['rows'],list) and t['rows']
            seen=set()
            for r in t['rows']:
                assert isinstance(r['item'],str) and r['item'].strip() and isinstance(r['period'],str) and r['period'].strip() and type(r['value']) in (int,float) and math.isfinite(r['value'])
                key=(r['item'],r['period']); assert key not in seen; seen.add(key)
    except (AssertionError,KeyError,TypeError,ValueError,OSError): return jsonify(error='Invalid dataset: preserve table IDs and units; require unique finite observations'),400
    backup=f.with_suffix('.json.bak'); backup.write_bytes(f.read_bytes()); tmp=f.with_suffix('.tmp'); tmp.write_text(json.dumps(tables,ensure_ascii=False,allow_nan=False)); tmp.replace(f)
    return jsonify(ok=True)
with db() as c:
    c.execute("CREATE TABLE IF NOT EXISTS feedback(id INTEGER PRIMARY KEY, category TEXT NOT NULL, message TEXT NOT NULL, created TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open')")
@app.post('/api/feedback')
def submit_feedback():
    d=request.get_json(silent=True)
    if not isinstance(d,dict): return jsonify(error='Invalid feedback'),400
    category=d.get('category'); message=d.get('message')
    if category not in ('Incorrect data','Technical issue','Feature suggestion') or not isinstance(message,str) or not 10<=len(message.strip())<=2000: return jsonify(error='Choose a category and enter 10–2000 characters'),400
    u=user()
    with db() as c:
        c.execute("INSERT INTO feedback(category,message,created) VALUES(?,?,datetime('now'))",(category,message.strip()))
        if not u or u['role']!='admin': record_engagement(c,'feedback','submitted')
    return jsonify(ok=True),201
@app.get('/api/admin/feedback')
@admin_only
def list_feedback():
    with db() as c: return jsonify([dict(r) for r in c.execute('SELECT * FROM feedback ORDER BY id DESC LIMIT 500')])
@app.post('/api/admin/feedback/<int:fid>')
@admin_only
def resolve_feedback(fid):
    d=request.get_json(silent=True); status=d.get('status') if isinstance(d,dict) else None
    if status not in ('open','resolved'): return jsonify(error='Invalid status'),400
    with db() as c:
        if not c.execute('UPDATE feedback SET status=? WHERE id=?',(status,fid)).rowcount: return jsonify(error='Feedback not found'),404
    return jsonify(ok=True)
if __name__=='__main__':
    import sys
    if '--init-admin' in sys.argv:
        import getpass
        pw=getpass.getpass('Administrator password (local demo may use admin): ')
        if not pw or len(pw)>128 or (IS_PRODUCTION and len(pw)<12): raise SystemExit('Invalid password (production requires at least 12 characters)')
        with db() as c:
            c.execute("INSERT INTO users(username,password,role,created_at) VALUES('admin',?,'admin',?) ON CONFLICT(username) DO UPDATE SET password=excluded.password,role='admin',suspended=0",(ph.hash(pw),int(time.time())))
            c.execute("DELETE FROM sessions WHERE user_id=(SELECT id FROM users WHERE username='admin')")
        print('Local administrator initialized.')
    else: app.run(host='127.0.0.1',port=18184)

