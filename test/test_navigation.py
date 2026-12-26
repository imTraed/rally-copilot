import unittest
from unittest.mock import patch
from app import app
import navigation_api as nav
class NavigationTests(unittest.TestCase):
 def setUp(self):
  self.client=app.test_client();nav._route_cache.clear();nav._search_cache.clear()
 def test_invalid_points(self):
  self.assertEqual(self.client.post('/api/navigation/route',json={'points':[{'lat':200,'lon':0},{'lat':0,'lon':0}]}).status_code,400)
 def test_no_route_has_no_fabricated_line(self):
  with patch.object(nav,'fetch_json',return_value={'code':'NoRoute'}):
   r=self.client.post('/api/navigation/route',json={'points':[{'lat':0,'lon':0},{'lat':0,'lon':.1}]})
   self.assertEqual(r.status_code,422);self.assertNotIn('geometry',r.json)
 def test_route_profiles(self):
  result={'code':'Ok','routes':[{'geometry':{'type':'LineString','coordinates':[[0,0],[.1,0]]},'distance':100,'duration':10,'legs':[]}], 'waypoints':[]}
  with patch.object(nav,'fetch_json',return_value=result) as fetch:
   r=self.client.post('/api/navigation/route',json={'points':[{'lat':0,'lon':0},{'lat':0,'lon':.1}]})
   self.assertEqual(r.status_code,200);self.assertNotIn('radiuses',fetch.call_args.args[0]);self.assertIn('project-osrm',fetch.call_args.args[0]);self.assertEqual(r.json['profile'],'car')
   r=self.client.post('/api/navigation/route',json={'profile':'foot','points':[{'lat':0,'lon':0},{'lat':0,'lon':.1}]})
   self.assertIn('max_hiking_difficulty',fetch.call_args.args[0]);self.assertEqual(r.json['profile'],'foot');self.assertEqual(fetch.call_count,2)
 def test_search_cached(self):
  with patch.object(nav,'fetch_json',return_value=[{'lat':'-1.17','lon':'-78.53','display_name':'Pillaro'}]) as fetch:
   self.assertEqual(self.client.get('/api/navigation/search?q=Pillaro').status_code,200)
   self.client.get('/api/navigation/search?q=Pillaro');self.assertEqual(fetch.call_count,1)
if __name__=='__main__':unittest.main()
