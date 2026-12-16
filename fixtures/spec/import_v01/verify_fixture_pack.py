"""Verify authored synthetic fixture bytes/oracles ONLY. This is not an EIS importer.
Reads predetermined format/column/line choices from planning manifest. No auto-detection,
preview, quarantine implementation, or app/Library import is exercised.
"""
from pathlib import Path
import csv
import hashlib
import io
import json
import math
from decimal import Decimal

ROOT=Path(__file__).resolve().parent
M=json.loads((ROOT/'manifest.json').read_text(encoding='utf-8'))
checks=0

def check(ok,label):
    global checks
    checks+=1
    if not ok: raise AssertionError(label)

def close(a,b):
    return math.isclose(a,b,abs_tol=1e-12,rel_tol=1e-10)

for c in M['cases']:
    label=c['id']; data=(ROOT/c['path']).read_bytes()
    check(len(data)==c['bytes'],label+' byte size')
    check(hashlib.sha256(data).hexdigest()==c['sha256'],label+' sha256')
    check(hashlib.sha1(f'blob {len(data)}\0'.encode()+data,usedforsecurity=False).hexdigest()==c['git_blob'],label+' git blob')
    text=data.decode(c['encoding'],errors='strict')
    lines=text.splitlines(keepends=True)
    if c['expected_status']=='reject_header':
        declared=int(lines[1].split(':')[1])
        check(declared==c['header_lines'] and declared>len(lines),label+' impossible declared header')
        continue
    header_n=c['header_lines']
    check(next(csv.reader([lines[header_n-1]],delimiter=c['delimiter'],strict=True))==c['headers'],label+' column labels')
    if label=='C':
        check(lines[0].strip()=='EC-Lab ASCII FILE',label+' sample signature')
        check(int(lines[1].split(':')[1])==header_n,label+' declared header count')
    rd=csv.reader(io.StringIO(''.join(lines[header_n:]),newline=''),delimiter=c['delimiter'],strict=True)
    actual=[];last=0
    for tokens in rd:
        actual.append(([header_n+last+1,header_n+rd.line_num],tokens));last=rd.line_num
    check(len(actual)==c['expected_logical_records_after_header'],label+' logical records')
    check(sum(r['status']!='nondata' for r in c['rows'])==c['expected_data_rows'],label+' data record oracle count')
    check(sum(r['status']=='eligible' for r in c['rows'])==c['expected_eligible_rows'],label+' eligible oracle count')
    for (span,tokens),r in zip(actual,c['rows'],strict=True):
        check(span==r['physical_lines'],label+' physical line provenance')
        check(tokens==r['raw_tokens'],label+' exact raw token identity')
        if r['canonical'] is None: continue
        s=c['settings']; exp=r['canonical']
        # Explicit named fixtures only; this independently checks authored arithmetic,
        # not parser behavior. Decimal conversion precedes the rad/s identity.
        def d(col):return Decimal(tokens[s[col]].replace(',','.') if s['decimal']==',' else tokens[s[col]])
        if exp['f_Hz'] is None:
            check('f_col' not in s,label+' missing f remains unknown')
        else:
            f=d('f_col'); f=float(f)*({'kHz':1000,'Hz':1,'rad/s':1/(2*math.pi)}[s['f_unit']]);check(close(f,exp['f_Hz']),label+' frequency conversion')
        re=float(d('re_col'))*({'ohm':1,'kohm':1000}[s['re_unit']]);im=float(d('im_col'))*(-1 if s['im_sign']=='negative_imaginary' else 1)
        check(close(re,exp['Z_re_ohm']),label+' real impedance');check(close(im,exp['Z_im_ohm']),label+' signed imaginary impedance')
        if 'cycle_col' in s:check(int(tokens[s['cycle_col']])==exp['cycle'],label+' cycle')

by={c['id']:c for c in M['cases']}
for a,b in zip(by['A']['rows'][:2],by['B']['rows'],strict=True):
    check(all(close(a['canonical'][k],b['canonical'][k]) for k in ('f_Hz','Z_re_ohm','Z_im_ohm')),'A/B unit equivalence')
check(by['A']['rows'][1]['canonical']['f_Hz']==by['A']['rows'][2]['canonical']['f_Hz'] and by['A']['rows'][1]['raw_tokens']!=by['A']['rows'][2]['raw_tokens'],'duplicate f distinct observations')
check(-by['A']['rows'][-1]['canonical']['Z_im_ohm']<0,'inductive Nyquist y negative')
check(by['D']['rows'][1]['physical_lines']==[3,4],'quoted newline spans two lines')
check((ROOT/by['D']['path']).read_bytes().startswith(b'\xef\xbb\xbf'),'UTF8 BOM present')
check((ROOT/by['E']['path']).read_bytes().startswith(b'\xff\xfe'),'UTF16LE BOM present')
check(by['E']['headers'].count('Re/Ohm')==2,'duplicate headers retained')
check(Decimal('1.234') != Decimal('1234') and by['F']['rows'][0]['canonical'] is None,'unresolved locale has two distinct interpretations')
check('cm2' in by['H']['headers'][1] and by['H']['rows'][0]['canonical'] is None,'normalization not plain ohm')
check(all(r['canonical']['f_Hz'] is None for r in by['I']['rows']),'Nyquist-only has no invented frequency')
j=by['J']['rows']
check(math.isnan(float(j[1]['raw_tokens'][0])) and math.isinf(float(j[2]['raw_tokens'][1])),'known nonfinite tokens')
check(float(j[3]['raw_tokens'][0])<0 and float(j[4]['raw_tokens'][0])==0,'known negative/zero f')
check(j[5]['raw_tokens'][2]=='' and j[6]['raw_tokens']==[],'missing cell != blank logical record')
check(len(j[7]['raw_tokens'])==2 and len(j[8]['raw_tokens'])==4,'short/extra width')
try: Decimal(j[9]['raw_tokens'][1]); raise AssertionError('malformed token unexpectedly numeric')
except ArithmeticError: checks+=1
print(f'{len(M["cases"])} synthetic input files; {checks} fixture integrity/arithmetic checks passed. No candidate importer executed.')
