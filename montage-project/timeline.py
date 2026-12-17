# Single source of truth: all times in seconds == original video time (no cuts, nothing removed)
DUR=92.867
# (png, start, end, kind, cx, cy)   kinds: pop | slideL | slideR | drop | fade
OVERLAYS=[
 ('logo_bug',0.45,89.9,'fade',  None,None),
 ('t_original',2.05,5.0,'slideL',345,470),
 ('t_vs',2.35,5.0,'pop',625,470),
 ('t_fake',2.55,5.0,'slideR',815,470),
 ('t_ar1',5.35,9.2,'slideR',540,500),
 ('t_ar2',5.55,9.2,'slideR',540,640),
 ('p_tester',12.4,16.0,'drop',540,400),
 ('c_20w',21.4,26.2,'pop',540,560),
 ('p_place',28.5,32.3,'drop',540,400),
 ('p_iphone',36.5,40.0,'drop',540,400),
 ('p_fake',43.9,47.6,'drop',540,400),
 ('p_orig',47.9,53.8,'drop',540,400),
 ('c_100',59.9,63.9,'pop',540,560),
 ('t_q1',64.2,67.8,'slideR',540,520),
 ('t_q2',64.4,67.8,'slideR',540,660),
 ('p_stock',68.0,71.2,'drop',540,400),
 ('c_card',71.2,75.9,'pop',370,1415),
 ('c_old',71.7,75.9,'fade',370,1292),
 ('c_299',72.5,75.9,'pop',370,1432),
 ('p_deliv',73.95,77.3,'drop',540,400),
 ('p_guar',79.9,84.0,'drop',540,400),
]
END_CARD=90.4
# flash hits (subtle): time
FLASH=[2.05,5.35,21.4,59.9,64.2,72.5,END_CARD]
# SFX: (file, time, gain)
SFX=[('whoosh',1.70,0.30),('impact',2.05,0.42),('pop',2.38,0.35),('impact',2.58,0.30),
 ('whoosh',5.05,0.28),('tick',5.40,0.35),('tick',5.60,0.30),
 ('whoosh',12.1,0.18),('tick',12.5,0.30),
 ('whoosh',21.1,0.28),('impact',21.4,0.38),
 ('whoosh',28.2,0.18),('tick',28.6,0.30),('whoosh',36.2,0.18),('tick',36.6,0.30),
 ('whoosh',43.6,0.18),('tick',44.0,0.30),('whoosh',47.6,0.18),('tick',48.0,0.30),
 ('whoosh',59.6,0.28),('impact',59.9,0.38),('whoosh',63.9,0.26),('tick',64.3,0.32),('tick',64.5,0.28),
 ('whoosh',67.7,0.18),('tick',68.1,0.30),('whoosh',70.95,0.25),('pop',71.25,0.35),('tick',71.72,0.35),('swipe',72.12,0.40),('whoosh',72.2,0.22),('impact',72.5,0.48),('pop',72.55,0.25),('whoosh',73.7,0.22),('ding',73.98,0.55),('whoosh',79.6,0.18),('tick',80.0,0.30),
 ('whoosh',90.0,0.35),
]
