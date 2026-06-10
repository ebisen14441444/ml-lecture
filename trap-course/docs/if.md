# if文

## 基本形

```text
if 条件:
    実行する処理
```

```text
if 条件:
    実行する処理A
else:
    実行する処理B
```

```text
if 条件1:
    実行する処理A
elif 条件2:
    実行する処理B
else:
    実行する処理C
```

## 機械学習でよく出る用語

- 予測確率: モデルが「そのクラスらしい」と判断した確率
- しきい値 (threshold): 確率を 0/1 に変換する境界値
- train: 学習用の処理
- submit: 提出用の処理
- fold: データ分割の番号

## ifのみ の練習

### 例1: スコア更新があったときだけ表示

```python
best_auc = 0.81
current_auc = 0.84

if current_auc > best_auc:
    print("ベスト更新")
```

### 例2: 予測確率が高いものだけ確認

```python
pred = 0.91

if pred >= 0.90:
    print("高確率サンプル")
```

## if else の練習

### 例1: train と submit の切り替え

```python
mode = "submit"

if mode == "submit":
    print("提出ファイルを作ります")
else:
    print("学習を実行します")
```

### 例2: 予測確率を 0/1 に変換

```python
pred = 0.73
threshold = 0.50

if pred >= threshold:
    label = 1
else:
    label = 0

print(label)
```

## if elif else の練習

### 例1: mode を3種類で分岐

```python
mode = "train"

if mode == "submit":
    print("提出処理")
elif mode == "train":
    print("学習処理")
else:
    print("モードエラー")
```

### 例2: スコアでランク分け

```python
auc = 0.86

if auc >= 0.90:
    print("Aランク")
elif auc >= 0.80:
    print("Bランク")
else:
    print("Cランク")
```

### 例3: fold番号で簡単分岐

```python
fold = 2

if fold == 0:
    print("fold0 を検証に使う")
elif fold == 1:
    print("fold1 を検証に使う")
else:
    print("それ以外のfold")
```

!!! tip "インデント"
    コロン `:` の後は字下げが必要です。VS Code では通常 Enter を押すと自動で字下げされます。
    Python では字下げが文法そのものなので、見た目ではなく必須ルールです。

## 演習

!!! question "演習1"
    ifのみ: `current_auc = 0.79`, `best_auc = 0.81` のとき、
    更新がある場合だけ "ベスト更新" を表示しよう。

!!! question "演習2"
    if else: `pred = 0.41`, `threshold = 0.50` のとき、
    `pred >= threshold` なら 1、それ以外は 0 を表示しよう。

!!! question "演習3"
    if elif else: `auc = 0.77` のとき、
    0.90以上はA、0.80以上はB、それ以外はC を表示しよう。

## まとめ

- `ifのみ` は「条件を満たすときだけ処理」を書く
- `if else` は「2択の分岐」を書く
- `if elif else` は「3つ以上の分岐」を書く
