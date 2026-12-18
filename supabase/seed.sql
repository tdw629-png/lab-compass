-- 랩나침반 예시 데이터 (가상 인물·가상 실적, 실제 개인정보 아님)

insert into public.professors (author_id,name,name_ko,affiliation,paper_count,citation_count,h_index,source,is_sample) values
('sample-001','Minjun Kang','강민준','가나대학교 컴퓨터공학과',7,322,6,'sample',true),
('sample-002','Seoyeon Lee','이서연','다라대학교 생명공학과',5,159,4,'sample',true),
('sample-003','Jihoon Park','박지훈','마바대학교 기계공학과',6,309,5,'sample',true),
('sample-004','Hana Choi','최하나','사아대학교 교육학과',5,200,4,'sample',true);

insert into public.papers (paper_id,title,year,venue,citation_count,fields_of_study,abstract_source,source,is_sample) values
('sample-p-001','Efficient Transformer Inference on Edge Devices',2026,'ACL',0,array['Computer Science'],'sample','sample',true),
('sample-p-002','Lightweight Attention for Mobile Vision',2025,'NeurIPS',16,array['Computer Science'],'sample','sample',true),
('sample-p-003','Federated Learning with Sparse Updates',2024,'NeurIPS',12,array['Computer Science'],'sample','sample',true),
('sample-p-004','Knowledge Distillation for Korean Language Models',2023,'NeurIPS',45,array['Computer Science'],'sample','sample',true),
('sample-p-005','Energy-Aware Neural Architecture Search',2021,'ACL',100,array['Computer Science'],'sample','sample',true),
('sample-p-006','Quantization-Robust Training for Vision Transformers',2020,'NeurIPS',30,array['Computer Science'],'sample','sample',true),
('sample-p-007','On-Device Speech Recognition with Low Latency',2019,'IEEE TMC',119,array['Computer Science'],'sample','sample',true),
('sample-p-008','CRISPR Screening of Stress Response Genes in Yeast',2026,'Cell Reports',0,array['Biology','Medicine'],'sample','sample',true),
('sample-p-009','Single-Cell Atlas of Plant Root Development',2025,'PLoS Genetics',6,array['Biology','Medicine'],'sample','sample',true),
('sample-p-010','Protein Stability Prediction from Sequence',2024,'Nature Plants',10,array['Biology','Medicine'],'sample','sample',true),
('sample-p-011','Microbiome Shifts under Drought Conditions',2023,'Nature Plants',33,array['Biology','Medicine'],'sample','sample',true),
('sample-p-012','Gene Regulatory Networks in Rice Seedlings',2021,'PLoS Genetics',110,array['Biology','Medicine'],'sample','sample',true),
('sample-p-013','Thermal Management of Battery Packs with Phase Change Materials',2026,'Applied Thermal Engineering',0,array['Engineering','Materials Science'],'sample','sample',true),
('sample-p-014','Additive Manufacturing of Lattice Heat Sinks',2025,'IEEE/ASME TMECH',5,array['Engineering','Materials Science'],'sample','sample',true),
('sample-p-015','Vibration Control in Lightweight Robot Arms',2024,'Additive Manufacturing',16,array['Engineering','Materials Science'],'sample','sample',true),
('sample-p-016','Fatigue Life of 3D-Printed Titanium Parts',2023,'Applied Thermal Engineering',51,array['Engineering','Materials Science'],'sample','sample',true),
('sample-p-017','Soft Gripper Design for Delicate Objects',2021,'Applied Thermal Engineering',105,array['Engineering','Materials Science'],'sample','sample',true),
('sample-p-018','Digital Twin for Predictive Maintenance',2020,'Additive Manufacturing',132,array['Engineering','Materials Science'],'sample','sample',true),
('sample-p-019','Learning Analytics for Early Dropout Detection',2026,'British Journal of Educational Technology',0,array['Education','Psychology'],'sample','sample',true),
('sample-p-020','Self-Regulated Learning in Online Courses',2025,'Computers & Education',9,array['Education','Psychology'],'sample','sample',true),
('sample-p-021','Teacher Feedback and Student Motivation',2024,'British Journal of Educational Technology',44,array['Education','Psychology'],'sample','sample',true),
('sample-p-022','AI Tutors in Secondary Mathematics Classrooms',2023,'Computers & Education',72,array['Education','Psychology'],'sample','sample',true),
('sample-p-023','Measuring Reading Engagement with Eye Tracking',2021,'Computers & Education',75,array['Education','Psychology'],'sample','sample',true);

update public.papers set abstract = 'This study investigates ' || title || '. We propose a new approach and evaluate it on benchmark data. Results show consistent improvements over prior methods. We discuss limitations and directions for future work.' where is_sample and abstract is null;

insert into public.professor_papers (author_id,paper_id) values
('sample-001','sample-p-001'),
('sample-001','sample-p-002'),
('sample-001','sample-p-003'),
('sample-001','sample-p-004'),
('sample-001','sample-p-005'),
('sample-001','sample-p-006'),
('sample-001','sample-p-007'),
('sample-002','sample-p-008'),
('sample-002','sample-p-009'),
('sample-002','sample-p-010'),
('sample-002','sample-p-011'),
('sample-002','sample-p-012'),
('sample-003','sample-p-013'),
('sample-003','sample-p-014'),
('sample-003','sample-p-015'),
('sample-003','sample-p-016'),
('sample-003','sample-p-017'),
('sample-003','sample-p-018'),
('sample-004','sample-p-019'),
('sample-004','sample-p-020'),
('sample-004','sample-p-021'),
('sample-004','sample-p-022'),
('sample-004','sample-p-023');

insert into public.patents (author_id,title,application_no,application_date,status,kipris_url,source,is_sample) values
('sample-001','엣지 기기용 경량 신경망 추론 장치 및 방법',null,'2023-04-12','등록','https://www.kipris.or.kr','sample',true),
('sample-001','연합학습 통신량 절감 방법',null,'2025-09-03','출원','https://www.kipris.or.kr','sample',true),
('sample-002','스트레스 내성 효모 균주 및 그 제조 방법',null,'2022-11-20','등록','https://www.kipris.or.kr','sample',true),
('sample-002','식물 뿌리 단일세포 분리 키트',null,'2024-06-15','출원','https://www.kipris.or.kr','sample',true),
('sample-002','단백질 안정성 예측 시스템',null,'2026-02-08','출원','https://www.kipris.or.kr','sample',true),
('sample-003','상변화물질을 이용한 배터리 냉각 모듈',null,'2021-08-30','등록','https://www.kipris.or.kr','sample',true),
('sample-003','격자 구조 방열판 적층 제조 방법',null,'2024-03-22','등록','https://www.kipris.or.kr','sample',true),
('sample-003','부드러운 로봇 그리퍼',null,'2026-05-10','출원','https://www.kipris.or.kr','sample',true),
('sample-004','학습 이탈 조기 예측 시스템',null,'2024-10-01','출원','https://www.kipris.or.kr','sample',true);

insert into public.projects (author_id,title,agency,project_type,start_date,end_date,budget_krw,ntis_url,source,is_sample) values
('sample-001','온디바이스 AI 경량화 핵심기술 개발','정보통신기획평가원','national','2023-03-01','2027-12-31',450000000,'https://www.ntis.go.kr','sample',true),
('sample-001','스마트폰 음성인식 최적화','가상전자(주)','industry','2025-01-01','2026-06-30',120000000,'https://www.ntis.go.kr','sample',true),
('sample-002','기후변화 대응 작물 유전체 연구','한국연구재단','national','2022-05-01','2026-04-30',380000000,'https://www.ntis.go.kr','sample',true),
('sample-002','미생물 기반 비료 개발','가상바이오(주)','industry','2024-07-01','2028-06-30',90000000,'https://www.ntis.go.kr','sample',true),
('sample-002','단일세포 식물 아틀라스 구축','농촌진흥청','national','2026-03-01','2030-02-28',520000000,'https://www.ntis.go.kr','sample',true),
('sample-003','전기차 배터리 열관리 시스템 개발','산업통상자원부','national','2021-06-01','2025-05-31',600000000,'https://www.ntis.go.kr','sample',true),
('sample-003','금속 3D프린팅 부품 신뢰성 평가','가상모빌리티(주)','industry','2024-01-01','2027-12-31',250000000,'https://www.ntis.go.kr','sample',true),
('sample-004','AI 기반 맞춤형 학습 지원 연구','한국연구재단','national','2025-09-01','2028-08-31',150000000,'https://www.ntis.go.kr','sample',true);
