/* 完全合成去識別化測試樣本：保留民國年換算、反轉血壓、跨紀錄矛盾、病況改變、
   多科別時序病程、藥物整併與缺數值檢驗等測試情境，不含任何真實個案或醫護人員資訊。 */
export const SYNTHETIC_STROKE_SAMPLE = `2026/12/28 急診醫學科 林示範 
◎Chief Complaint:
Sudden-onset right-sided weakness and slurred speech
◎Present Illness:
This 73-year-old male with underlying HTN and T2DM had fallen down without head injury before arrival. Symptom onset was 民國115年12月26日22時00分.
TOCC: no fever, no cough.
◎Past History:
HTN
T2DM
◎Allergy History:
No Known Allergies
◎Physical Examination:
Vital signs: BT: 36.5 HR: 73 RR: 16 BP: 215/94 SpO2: 95% GCS E4V5M6
Breathing sound :
Normal(+) Crackles(-)
Sensory impairment :
Present
Finger to nose test :
Abnormal
◎Impression:
Suspected acute ischemic stroke
I63.9 Cerebral infarction, unspecified
I11.0 Hypertensive heart disease with heart failure
-------------------------
Progress Note
2026/12/27
[14:30]
#P#檢傷
檢傷級數: 2
體重: 70 kg
主訴: 右側肢體無力、講話不清
舒張壓/收縮壓 :94/215mmHg
BT: 36.5 HR: 73 RR: 16 SpO2: 95% E4V5M6
(緊急血液)CBC+DC
(緊急生化)Creatinine
(緊急生化)Na
(緊急生化)K
(緊急生化)GPT
Prothrombin time (PT) / aPTT
Finger stick glucose
Brain CT (non-contrast)
Chest PA
EKG
0.9% Normal Saline 500 mL IVD
[15:10]
Brain CT: No intracranial hemorrhage. Suspected chronic small vessel change.
CXR: No active lung lesion.
EKG: Normal sinus rhythm.
啟動CVA小組
115-12-27 15:42 急診會診(30分鐘) 照會 神經內科 陳示範醫師
[16:16]
115-12-27 16:16 開立住院許可證 收治神經內科陳示範醫師。
transfer to obn
Bokey EM 100mg 3 Cap PO STAT
Colton 75mg 4 Tab PO STAT
Famotidine 20mg 1 Tab PO BID
[17:10]
Neuro consultation completed.
[Impression] Minor ischemic stroke, suspected left subcortical infarction
Bokey EM 100mg 1 Cap PO QDAC
Colton 75mg 1 Tab PO QD
Forxiga 10mg 1 Tab PO QD
Lodiglit 15/850mg 1 Tab PO QD
[22:30]
<Progress note>
Subject:
Patient reported improvement in right-side weakness. No new focal sign.
Object:
BP: 141/87 mmHg HR: 76 RR: 16 BT: 36.4 SpO2: 96%
Chest: coarse breathing sound noted.
Newly noted easy choking when drinking water.
Plan:
Keep close monitoring and swallowing precaution.
2026/12/28
[08:15]
admit to 0706S
病人轉送 Order: 一般病房無手術 穩定三級（傳送人員）
-------------------------
被會科別：神經內科 日期：2026/12/27 15:42 陳示範 (#9001)
回覆時間：2026/12/27 15:55
Request
Evaluate suspected acute ischemic stroke.
Reply
最後正常時間：民國115年12月26日22時00分
pre-Stroke mRS: 1
[TOTAL]: 5
[4]: 1
[5B]: 1
[6B]: 1
[10]: 2
Patient denied recent falls. No history of smoking.
[Neurological examination]
GCS: E4V5M6, alert
Dysarthria (+), Dysphagia (-)
Muscle power RU/LU/RL/LL = 4/5/4/5
Finger-nose-finger test: No dysmetria
No sensory deficit
[Impression]
Minor ischemic stroke, suspected left subcortical infarction
[Suggestions]
1. Dual antiplatelet therapy (Aspirin + Clopidogrel)
2. Admit to neurology ward for stroke workup
-------------------------
12/27 14:35
CBC+DC
12/27 14:35
Creatinine
12/27 14:35
Na
12/27 14:35
K
12/27 14:35
GPT
12/27 14:35
PT/aPTT
12/27 14:35
Finger stick glucose
12/27 16:18
Bokey EM 100mg 3 Cap PO STAT
12/27 16:18
Colton 75mg 4 Tab PO STAT
12/27 16:18
Famotidine 20mg 1 Tab PO BID
12/27 16:20
0.9% Normal Saline 500 mL IVD
run 60 ml/hr
12/27 17:15
Bokey EM 100mg 1 Cap PO QDAC
12/27 17:15
Colton 75mg 1 Tab PO QD
12/27 17:15
Forxiga 10mg 1 Tab PO QD
12/27 17:15
Lodiglit 15/850mg 1 Tab PO QD
`;
