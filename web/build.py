"""Genera web/datos.json a partir de fichas/, conocimiento/ y aprendizaje-pymasa.md.
Uso: python3 web/build.py   (después, volver a publicar la carpeta web/)"""
import json, re, pathlib
R = pathlib.Path(__file__).resolve().parent.parent
F = R / 'fichas'
AREAS = {'arquitectonicos': 'Arquitectónicos', 'industriales': 'Industriales', 'elastomeros': 'Elastómeros',
         'aplicacion': 'Productos para aplicación', 'quimicos-construccion': 'Químicos para la construcción', 'equipos': 'Equipos'}

# Rendimientos para la calculadora, tomados de cada ficha.
# mano: m²/L por mano · sis: m²/L ya con 'manos' manos · conc: por mano, por litro de concentrado
# kg: kg/m² del sistema · dudoso: unidad en duda (m²/L o L/m²) · lm2: L/m² del sistema
# ml: metros lineales por litro en franja de 10 cm · cub: m² por cubeta
PM = 'La ficha no aclara si el rendimiento es por mano. Se calcula por mano, que es lo más conservador.'
MZ = 'Litros de mezcla de los componentes. Rendimiento teórico de la ficha.'
def v(m, a, b, manos, n='', nota='', **k): return dict(m=m, min=a, max=b, manos=manos, n=n, nota=nota, **k)
CALC = {
 **{c: [v('sis', 6, 9, 2)] for c in ('1021', '1061', '1091')}, '1135': [v('sis', 8, 10, 2)], '1700': [v('sis', 10, 13, 2)], '1975': [v('sis', 11, 13, 2)], '1121': [v('sis', 8, 10, 2)], '1171': [v('sis', 8, 10, 2)],
 '1200': [v('sis', 10, 12, 2)], '1300': [v('sis', 10, 12, 2)], '1521': [v('sis', 9, 12, 2)], '1595': [v('sis', 11, 13, 2)],
 '1403': [v('mano', 8, 16, 1, nota=PM)], '1405': [v('mano', 8, 10, 1, nota=PM)], '1414': [v('mano', 8, 12, 1, nota=PM)],
 '1415': [v('mano', 5, 7, 2, nota=PM)], '1416': [v('mano', 6, 10, 1, nota=PM)],
 '1418': [v('mano', 9, 9, 2, nota='La ficha da 9 m²/L a 1 milésima de espesor seco.')],
 '1419': [v('mano', 5, 7, 2, nota=PM)], '1429': [v('mano', 5, 7, 1, nota=PM)], '1466': [v('mano', 6, 10, 1, nota=PM)],
 '1428': [v('mano', 2, 4, 1, 'alta porosidad', PM), v('mano', 5, 7, 1, 'baja porosidad', PM)],
 '1401': [v('conc', 30, 40, 1, dil=3)], '1431': [v('conc', 30, 40, 1, dil=3)], '1437': [v('conc', 30, 40, 1, dil=3)],
 '1411': [v('conc', 10, 12, 1, dil=3)], '1611': [v('conc', 10, 12, 1, dil=3)],
 '1601': [v('mano', 5, 5, 1, nota='La ficha dice "hasta 5 m²/L": en superficies porosas rendirá menos.')],
 '1410': [v('cub', 28, 32, 3, 'superficie rugosa'), v('cub', 43, 47, 3, 'superficie lisa')],
 '1628': [v('sis', round(60/19, 3), round(70/19, 3), 2, nota='La ficha da 60 a 70 m² por cubeta de 19 L, pero al espesor que pide (2 manos de 8 a 12 mils húmedos) salen 31 a 47 m². Confirmar con Osel antes de cotizar.')],
 '1408': [v('mano', 8, 16, 1, nota=PM)], '1421': [v('mano', 2, 4, 2, nota=PM)], '2605': [v('mano', 8, 10, 1, nota=PM)], '2607': [v('conc', 8, 14, 1, dil=3)],
 '2615': [v('mano', 9, 11, 2, nota=PM)], **{c: [v('mano', 11, 13, 2, nota=PM)] for c in ('2635', '2675')},
 **{c: [v('mano', 9, 10, 2, nota=PM)] for c in ('2021', '2055', '2085', '2655')}, **{c: [v('mano', 6, 12, 2, nota=PM)] for c in ('2821', '9108')},
 '3810': [v('mano', 6, 12, 1, nota=PM)], '3812': [v('mano', 6, 10, 1, nota=PM)], '3825': [v('mano', 5, 7, 1, nota=PM)], **{c: [v('mano', 5, 7, 2, nota=PM)] for c in ('3834', '3835')},
 '493146': [v('sis', 3, 5, 2)], '2270': [v('mano', round(14.9/1.9, 2), round(14.9/1.1, 2), 1, '1.1 a 1.9 mils secos', 'Rendimiento teórico calculado con el dato de la ficha a 1 mil.')],
 **{c: [v('mano', a, a, 1, n, MZ if k else 'Rendimiento teórico de la ficha.')] for c, a, n, k in (
  ('8415', 10.7, '3 mils secos', 1), ('8466', 15.7, '1 mil seco', 0), ('8468', 4, '6 mils secos', 1), ('8470', 13.19, '2 mils secos', 1), ('8471', 8.8, '3 mils secos', 1),
  ('8472', 9.3, '3 mils secos', 1), ('8475', 8.79, '3 mils secos', 1), ('8476', 13.19, '2 mils secos', 1), ('8480', 3.8, '3 mils secos', 0), ('8485-0024', 7.6, '2 mils secos', 0),
  ('8485-5007', 6.5, '2 mils secos', 0), ('8640', 3.27, '12 mils secos', 1), ('8650', 3.93, '10 mils secos', 1), ('8651', 3.93, '10 mils secos', 1), ('8655', .25, '160 mils (4 mm)', 1),
  ('8660', 3.28, '12 mils secos', 1), ('8664', 3.02, '13 mils secos', 1), ('8665', 7.87, '5 mils secos', 1), ('8675', 2.4, '16 mils secos', 1), ('8680', 6.5, '3 mils secos', 1), ('8685', .096, '1 cm', 1))},
 '1662': [v('lm2', 1.1, 1.3, 2)], '1665': [v('lm2', 1, 1, 2, nota='La ficha dice 1 m²/L; en este caso equivale a 1 L/m².')],
 **{c: [v('kg', 1.5, 2, 2, d=[1.2, 1.4])] for c in ('1606', '1612', '1613', '1644')}, '1642': [v('kg', 1.5, 2, 2, d=[1.2, 1.5])],
 **{c: [v('dudoso', 1.1, 1.6, 2)] for c in ('1608', '1622', '1623', '1632', '1633', '1672', '1673')},
 **{c: [v('dudoso', 1.1, 1.3, 2)] for c in ('1682', '1683')},
 **{c: [v('mano', 6, 12, 2, nota=PM)] for c in ('3010', '3021', '8000', '9100')}, '3121': [v('mano', 6, 10, 2, nota=PM)],
 '8401': [v('mano', 7.39, 7.39, 1, '4 mils secos', 'Litros de mezcla A + B. Rendimiento teórico de la ficha.'),
          v('mano', 4.92, 4.92, 1, '6 mils secos', 'Litros de mezcla A + B. Calculado con 75 % de sólidos en volumen.')],
 '4301': [v('ml', 35, 40, 1)], '4307': [v('ml', 28, 32, 1)], '4391': [v('ml', 26, 30, 1)], '4392': [v('ml', 26, 30, 1)],
}
# Envases de venta en litros. En kits, el volumen de la mezcla completa; [] cuando el contenido no está claro.
ENV = {'8401': [36, 18, 8], '1410': [], '1403': [19, 4, 1], '493146': [5, 1.2], '2270': [19, 4], '8415': [18, 4], '8466': [18, 4], '8468': [18, 4], '8480': [18],
       **{c: [4] for c in ('8470', '8471', '8472', '8475', '8476')}, '8640': [54, 12], '8650': [], '8651': [16, 4], '8655': [], '8660': [], '8664': [], '8665': [],
       '8675': [54, 12], '8680': [18, 4], '8685': [18, 4]}
KW = {'3310-3315': [str(x) for x in range(3310, 3316)], '3330-0001/0003/0005': ['3330'], '3330-0013/0098': ['3330'],
      '8000': ['8000', '8021', '8061', '8062', '8063', '8064', '8098'], 
      }
# Números de línea y de colores con los que también se busca un producto
LINEA = {'1221': '1200', '1321': '1300', '1721': '1700', '2821': '2800', '3021': '3000', '3121': '3100', '9121': '9100'}

def limpiar(t): return re.sub(r'\]\(<[^>]*>\)', ']', t)
out, usados = [], set()
idx = (F / 'INDICE.md').read_text()
con, _, solo = idx.partition('## Productos con solo hoja de seguridad')
for l in con.splitlines():
    m = re.match(r'\| (.+?) \| (.+?) \| (.+?) \| (.+?) \| (.+?) \| \[Ficha\]\((.+?)\) \|', l)
    if not m: continue
    prod, marca, area, res, rev, p = m.groups()
    md = (F / p).read_text()
    c = re.search(r'^- Código: (.+)$', md, re.M)
    cod = c.group(1).strip() if c else prod.split()[0]
    cods = KW.get(cod) or [x.strip() for x in cod.split(',')]
    cods += [LINEA[x] for x in cods if x in LINEA and LINEA[x] not in cods]
    env = md.partition('## Envasado')[2].split('\n## ')[0]
    pk = ENV.get(cods[0]) if cods[0] in ENV else sorted({int(x) for x in re.findall(r'(\d+) litros?', env) if int(x) <= 20}, reverse=True)
    orig = re.search(r'`(originales/[^`]+\.pdf)`(?: \(\[copia anterior\]\((https://[^)]+)\))?', md, re.I)
    calc = next((CALC[x] for x in cods if x in CALC), None)
    if calc: usados.update(x for x in cods if x in CALC)
    out.append(dict(t='f', id=p.split('/')[-1][:-3], cod=cod, cods=cods, nombre=prod[len(cod):].strip() if prod.startswith(cod) else prod.split(' ', 1)[1],
                    marca=marca, area=AREAS[p.split('/')[0]], res=res, rev=rev, orig=orig and (orig.group(2) or orig.group(1)), env=pk, calc=calc, md=md))
for l in solo.splitlines():
    m = re.match(r'\| (.+?) \| \[HDS\]\(<(?:\.\./)?(.+?)>\) \|', l)
    if m:
        cod = re.match(r'^((?:AAO, ABM, ANM)|(?:[\d-]+[AB]?(?:, )?)+)', m[1]).group(0)
        out.append(dict(t='h', cod=cod.strip(), cods=[x.strip() for x in cod.split(',')], nombre=m[1][len(cod):].strip(), orig=m[2]))
for i, f in (('guia', F / 'GUIA-SELECCION.md'), ('pendientes', F / 'PENDIENTES.md'), ('seguridad', F / 'SEGURIDAD.md'), ('aprendizajes', R / 'aprendizaje-pymasa.md')):
    out.append(dict(t='d', id=i, md=limpiar(f.read_text())))
# Manuales técnicos: un registro por sección, para que el chat lea solo la que necesita
for pre, arch, nom in (('OBRA', 'obra-v1', 'Obra'), ('M03', 'm03-patologia', 'Patología de la construcción'), ('M05', 'm05-humedades', 'Humedades e impermeabilización'), ('M06', 'm06-quimica', 'Química de recubrimientos')):
    for s in re.split(r'^## ', (R / 'conocimiento' / (arch + '.md')).read_text(), flags=re.M)[1:]:
        tit, _, md = s.partition('\n')
        m = re.match(r'(\S+?) [·|] (.+)', tit)
        cod, tit = m.groups() if m else ('REF', tit)
        if cod == 'REF' and pre != 'OBRA': continue  # directorio de M03: solo repite los rangos de códigos
        cods = ['OBRA-' + cod if pre == 'OBRA' else cod] + (['M03-91'] if cod == 'M03-90' else [])
        out.append(dict(t='m', id='m-' + cods[0], cod=cods[0], cods=cods, nombre=re.sub(r' \[[A-Z, ]+\]$', '', tit), area='Manuales técnicos', res='Manual de ' + nom.lower(), rev='dic 2026',
                        **({'cat': 1} if re.match(r'M0[56]-O|M03-93', cod) else {}), md=md.strip()))
assert len({c for x in out if x['t'] == 'm' for c in x['cods']}) == sum(len(x['cods']) for x in out if x['t'] == 'm')
assert not set(CALC) - usados, set(CALC) - usados
(R / 'web/datos.json').write_text('[\n' + ',\n'.join(json.dumps(x, ensure_ascii=False) for x in out) + '\n]\n')
n = [sum(x['t'] == k for x in out) for k in 'fhdm']
print('fichas %d · solo HDS %d · documentos %d · temas de manuales %d' % tuple(n))
if __name__ == '__main__':
    for x in out:
        if x['t'] == 'f': print(x['cod'], '|', x['nombre'][:45], '|', x['env'], '|', 'calc' if x['calc'] else '-', '|', x['orig'])
        if x['t'] == 'h': print('HDS', x['cods'], x['nombre'][:40])
