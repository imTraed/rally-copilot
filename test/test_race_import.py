import unittest
from race_results import parse_results
class ImportTests(unittest.TestCase):
 def test_both_stage_headers_and_missing_times(self):
  for label in ['P1','Prime 1']:
   html=f'<h1>Otra carrera</h1><table><tr><th>Nº</th><th>Nombre</th><th>Categoria</th><th>{label}</th><th>P2</th><th>Total</th></tr><tr><td>74</td><td>Fran</td><td>Cuadrones Open</td><td>00:28:49.447</td><td></td><td>00:28:49.447</td></tr></table>'
   d=parse_results(html,'https://cronometrajeinstantaneo.com/resultados/test')
   self.assertEqual(d['title'],'Otra carrera')
   self.assertEqual(d['riders'][0]['stages'],[1729447,None])
   self.assertEqual(d['riders'][0]['category'],'Cuadrones Open')
if __name__=='__main__': unittest.main()
