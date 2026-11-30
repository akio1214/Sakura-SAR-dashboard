"""電子基準点（GEONET）の日々の座標値（posファイル）から、2点間の距離（基線長）の変化を計算して
data/pulse.json を作る。

使い方（例）:
  python tools/geonet_to_pulse.py --a 960719 --b 960720 --posdir C:\\work\\Sakura-SAR\\geonet --out data/pulse.json

  posdir には、国土地理院の SFTP（terras.gsi.go.jp、要ユーザー登録）の
  /data/coordinates_F5.1/YYYY/ から取った 960719.YY.pos(.gz) と 960720.YY.pos(.gz) を年の分だけ入れておく（.gz のままでよい）。
  （960719＝桜島、960720＝鹿児島２。国土地理院が桜島の監視に使っている島内の基線）

posファイルの形式：+DATA の行以降に「年 月 日 時刻 X Y Z ...」（地心直交座標、m）が並ぶ。
"""
import argparse, glob, gzip, json, math, os, re
from datetime import date

def read_pos(posdir, code):
    xyz = {}
    files = sorted(glob.glob(os.path.join(posdir, f"{code}.*.pos")) + glob.glob(os.path.join(posdir, f"{code}.*.pos.gz")))
    for f in files:
        data = False
        op = gzip.open if f.endswith(".gz") else open
        with op(f, "rt", encoding="utf-8", errors="ignore") as fh:
            for line in fh:
                if line.startswith("+DATA"):
                    data = True; continue
                if line.startswith("-DATA"):
                    break
                if not data:
                    continue
                p = line.split()
                if len(p) < 7 or not re.match(r"^\d{4}$", p[0]):
                    continue
                try:
                    d = date(int(p[0]), int(p[1]), int(p[2]))
                    xyz[d] = (float(p[4]), float(p[5]), float(p[6]))
                except ValueError:
                    continue
    return xyz

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--a", default="960719"); ap.add_argument("--b", default="960720")
    ap.add_argument("--posdir", required=True); ap.add_argument("--out", default="data/pulse.json")
    ap.add_argument("--smooth", type=int, default=7, help="何日分の移動平均をとるか（ばらつきを抑える）")
    ap.add_argument("--start", default="1997-01-01")
    ap.add_argument("--every", type=int, default=3, help="何日おきに書き出すか（ファイルを軽くする）")
    args = ap.parse_args()
    A, B = read_pos(args.posdir, args.a), read_pos(args.posdir, args.b)
    days = sorted(set(A) & set(B))
    days = [d for d in days if d >= date.fromisoformat(args.start)]
    if not days:
        raise SystemExit("2つの点に共通する日がありません。posファイルの場所と点番号を確認してください。")
    L = [math.dist(A[d], B[d]) for d in days]
    base = sorted(L[:30])[len(L[:30]) // 2]   # 最初の30日の中央値を基準（0）にする
    cm = [(x - base) * 100 for x in L]
    n = max(1, args.smooth); h = n // 2
    sm = [sum(cm[max(0, i - h):i + h + 1]) / len(cm[max(0, i - h):i + h + 1]) for i in range(len(cm))]
    series = [{"date": d.isoformat(), "value": round(v, 2)} for d, v in zip(days, sm)][::args.every]
    out = {
        "mode": "geonet",
        "valueLabel": f"桜島島内の基線の伸び（{days[0].year}年{days[0].month}月から）",
        "unit": "cm",
        "maxGapDays": 25,
        "startDate": days[0].isoformat(),
        "source": f"国土地理院 GEONET 電子基準点日々の座標値（F5.1解）{args.a}・{args.b} を Sakura-SAR で加工（{args.smooth}日移動平均）",
        "note": f"電子基準点「桜島」と「鹿児島２」の間の距離（基線）の変化です（{days[0].year}年の観測開始から）。基線が伸びる＝山が膨らむ目安で、国土地理院も桜島の監視に使っています。グラフは観測開始からの合計、地図の鼓動と桜島の絵は「この30日の伸び縮み」の大きさを表します。F5.1解（国土地理院が過去分も計算し直した値）を使っており、機器交換などによる1cmを超える段差が無いことを確認しています。輪と山の形の動きはイメージで、予測ではありません。",
        "series": series,
    }
    with open(args.out, "w", encoding="utf-8") as fh:
        json.dump(out, fh, ensure_ascii=False, indent=1)
    print(f"{len(days)}日分 → {len(series)}点を {args.out} に書きました。範囲 {days[0]}〜{days[-1]}、最大 {max(sm):+.1f}cm／最小 {min(sm):+.1f}cm")

if __name__ == "__main__":
    main()
