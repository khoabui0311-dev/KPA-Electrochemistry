"""Optional independent browser smoke; requires an installed Playwright Chromium.
Not a runtime requirement. Run with Python 3.12 from repository root.
"""
from pathlib import Path
import sys
import threading
from playwright.sync_api import sync_playwright, expect
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import server


def main():
    with server.make_server(0) as s:
        thread = threading.Thread(target=s.serve_forever, daemon=True); thread.start()
        base = f'http://127.0.0.1:{s.server_address[1]}'
        try:
            with sync_playwright() as p:
                browser = p.chromium.launch(headless=True)
                page = browser.new_page(viewport={'width':1366,'height':768})
                errors=[]; foreign=[]
                page.on('pageerror', lambda e: errors.append(str(e)))
                page.on('request', lambda r: foreign.append(r.url) if not r.url.startswith(base + '/') else None)
                page.goto(base)
                page.get_by_role('button',name='Load sample').click()
                expect(page.get_by_role('heading',name='Ideal RC spectrum')).to_be_visible()
                expect(page.locator('tbody tr')).to_have_count(9)
                expect(page.get_by_role('button',name='Import')).to_be_disabled()
                expect(page.get_by_role('button',name='Analyze')).to_be_disabled()
                page.get_by_role('button',name='Select source row r5').click()
                expect(page.get_by_role('button',name='Select source row r5')).to_have_attribute('aria-pressed','true')
                page.get_by_role('button',name='Plot preview').click()
                expect(page.locator('img.graph-img')).to_be_visible()
                assert page.locator('img.graph-img').evaluate('(img) => img.complete && img.naturalWidth > 0')
                page.get_by_role('button',name='Workbook').click()
                expect(page.get_by_role('button',name='Select source row r5')).to_have_attribute('aria-pressed','true')
                page.get_by_role('button',name='Repeated-frequency resistor').click()
                expect(page.locator('tbody tr')).to_have_count(4)
                assert page.locator('tbody tr td:nth-child(2)').all_text_contents() == ['100','1','10','10']
                expect(page.get_by_role('button',name='Select source row r3')).to_have_attribute('aria-pressed','false')
                page.get_by_role('button',name='Select source row r3').click(); page.get_by_role('button',name='Select source row r4').click()
                expect(page.get_by_role('button',name='Select source row r4')).to_have_attribute('aria-pressed','true')
                page.get_by_role('button',name='Graph',exact=True).click()
                expect(page.get_by_text('No static preview for this sample')).to_be_visible()
                page.get_by_role('button',name='Analysis',exact=True).click(); expect(page.get_by_text('Analysis is not connected')).to_be_visible()
                page.get_by_role('button',name='Results',exact=True).click(); expect(page.get_by_text('No analysis results')).to_be_visible()
                page.set_viewport_size({'width':390,'height':844}); page.get_by_role('button',name='Workbook').click()
                assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
                assert not foreign, foreign; assert not errors, errors
                browser.close(); print('Browser smoke passed')
        finally:
            s.shutdown(); thread.join(3)


if __name__ == '__main__': main()
