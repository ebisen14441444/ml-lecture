# for文

## ゴール

- 繰り返し処理を書ける
- リストや `range` と組み合わせられる
- `if` と一緒に使って絞り込みができる

## 基本形

```text
for 変数 in 対象:
    実行する処理
```

## rangeの使い方

- `range(5)` は 0, 1, 2, 3, 4
- `range(1, 6)` は 1, 2, 3, 4, 5
- `range(0, 10, 2)` は 0, 2, 4, 6, 8

```python
print(list(range(5)))
print(list(range(1, 6)))
print(list(range(0, 10, 2)))
```

## zipの使い方

- `zip(a, b)` は 2つのリストを「同じ位置どうし」でまとめる
- `for x, y in zip(a, b):` の形で同時に取り出せる
- 長さが違うときは「短い方」に合わせて止まる

```python
names = ["A", "B", "C"]
scores = [80, 65, 90]

for name, score in zip(names, scores):
    print(name, score)
```

## サンプルコード

### 例1: リストを順番に表示

```python
nums = [2, 4, 6, 8]

for n in nums:
    print(n)
```

### 例2: rangeで回数を指定

```python
for i in range(5):
    print(i)
```

### 例3: enumerateで番号つきで回す

```python
scores = [70, 85, 90]

for idx, s in enumerate(scores):
    print(idx, s)
```

### 例4: 合計を計算

```python
scores = [70, 85, 90]
total = 0

for s in scores:
    total += s

print(total)
```

### 例5: しきい値以上だけ表示（for + if）

```python
preds = [0.12, 0.85, 0.47, 0.93]
threshold = 0.50

for p in preds:
    if p >= threshold:
        print("採用:", p)
```

### 例6: zipで重み付き合計を作り、判定まで行う（少し複雑）

```python
weights = [0.2, 0.8, -0.3]
x = [1.0, 0.5, 2.0]
bias = 0.1
threshold = 0.0

score = 0
for w, xi in zip(weights, x):
    score += w * xi

score += bias

if score >= threshold:
    label = 1
else:
    label = 0

print("score:", score)
print("label:", label)
```

## 演習

!!! question "演習1"
    `range(1, 11)` を使って 1 から 10 まで表示しよう。

!!! question "演習2"
    リストの要素を2倍して新しいリストを作ろう。

!!! question "演習3"
    `preds = [0.3, 0.6, 0.9]`, `threshold = 0.5` を使って、
    しきい値以上の値だけ表示しよう。

!!! question "演習4"
    `weights = [0.4, -0.2]`, `x = [1.0, 2.0]`, `bias = 0.1` で
    例6と同じように score と label(0/1) を出してみよう。

!!! question "演習5"
    `scores = [70, 85, 90]` を `enumerate` で回して、
    `0 70` のように「番号 値」の形で表示しよう。

!!! question "演習6"
    `names = ["A", "B", "C"]` と `scores = [80, 65, 90]` を `zip` で回して、
    `A 80` のように「名前 点数」を表示しよう。

## 機械学習でよく使う場面

- 予測値を1件ずつチェックするとき
- 番号つきでログを確認したいとき
- しきい値で判定するとき
- 特徴量と重みを組み合わせて合計するとき

## まとめ

- `for` はデータ処理で最もよく使う構文の1つ
- `range` は「何回回すか」を作るときに使う
- `enumerate` は「番号つきで回したい」ときに使う
- `for` と `if` を組み合わせると、条件に合うデータだけ扱える
- `zip` を使うと2つの配列を同時に扱える
