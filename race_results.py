"""Import published stage durations; never interpret them as clock times."""
import re
import unicodedata
import urllib.request
from urllib.parse import urlsplit
from html.parser import HTMLParser
from datetime import datetime, timezone

DEFAULT_URL = 'https://cronometrajeinstantaneo.com/resultados/baja-tungurahua-3era-edicion-pillaro'

def duration_ms(value):
    m = re.fullmatch(r'(\d+):(\d{2}):(\d{2})(?:[.,](\d{1,3}))?', value.strip())
    if not m or int(m[2]) > 59 or int(m[3]) > 59:
        return None
    return (int(m[1])*3600 + int(m[2])*60 + int(m[3]))*1000 + int((m[4] or '').ljust(3, '0') or '0')

class ResultsTable(HTMLParser):
    def __init__(self):
        super().__init__(); self.rows=[]; self.row=None; self.cell=None; self.text=[]
    def handle_starttag(self, tag, attrs):
        if tag == 'tr': self.row=[]
        if tag in ('td', 'th') and self.row is not None: self.cell=[]
    def handle_data(self, data):
        self.text.append(data)
        if self.cell is not None: self.cell.append(data)
    def handle_endtag(self, tag):
        if tag in ('td', 'th') and self.cell is not None:
            self.row.append(' '.join(' '.join(self.cell).split())); self.cell=None
        if tag == 'tr' and self.row is not None:
            self.rows.append(self.row); self.row=None

def normal(s):
    return ''.join(c for c in unicodedata.normalize('NFD', s.lower()) if not unicodedata.combining(c)).strip()

def parse_results(markup, url):
    p=ResultsTable(); p.feed(markup)
    header=next((r for r in p.rows if any(re.fullmatch(r'(?:prime|p)\s*\d+', normal(x)) for x in r) and 'nombre' in [normal(x) for x in r]), None)
    if not header: raise ValueError('No se encontró una tabla compatible de primes.')
    h=[normal(x) for x in header]
    stages=[(i, x) for i,x in enumerate(header) if re.fullmatch(r'(?:Prime|P)\s*\d+', x, re.I)]
    def index(*names):
        return next(i for i,x in enumerate(h) if x in names)
    bib=index('nº','n°','numero'); name=index('nombre'); cat=index('categoria'); total=index('total')
    penalty=next((i for i,x in enumerate(h) if 'penas' in x), None)
    riders=[]
    for row in p.rows:
        if len(row)!=len(header) or not row[bib].isdigit(): continue
        riders.append(dict(bib=row[bib], name=row[name], category=row[cat],
            stages=[duration_ms(row[i]) for i,_ in stages], total=duration_ms(row[total]),
            penalty=row[penalty] if penalty is not None else ''))
    if not riders: raise ValueError('No hay competidores legibles en esta página.')
    text=' '.join(' '.join(p.text).split())
    updated=re.search(r'Última actualización:\s*([\d-]+\s+[\d:]+)',text)
    title=re.search(r'<h1[^>]*>(.*?)</h1>',markup,re.S|re.I)
    return dict(title=re.sub('<[^>]+>','',title[1]).strip() if title else url.rsplit('/',1)[-1], url=url, importedAt=datetime.now(timezone.utc).isoformat(),
        publishedAt=updated[1] if updated else 'No indicada', stages=[n for _,n in stages], riders=riders)

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise ValueError('Utiliza el enlace directo de los resultados, sin redirecciones.')

def fetch_results(url):
    parts=urlsplit(url)
    if parts.scheme!='https' or parts.netloc!='cronometrajeinstantaneo.com' or not parts.path.startswith('/resultados/'):
        raise ValueError('Usa un enlace HTTPS de cronometrajeinstantaneo.com/resultados/.')
    req=urllib.request.Request(url, headers={'User-Agent':'RallyCopilot/1.0'})
    with urllib.request.build_opener(NoRedirect).open(req, timeout=15) as response:
        data=response.read(3_000_001)
        if len(data)>3_000_000: raise ValueError('La página excede el tamaño admitido.')
    return parse_results(data.decode('utf-8', 'replace'), url)
