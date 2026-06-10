# 関数

## ゴール

- 関数を定義して再利用できる
- 引数と戻り値を理解する

## 基本形

```text
def 関数名(引数):
    処理
    return 戻り値
```

## サンプルコード

### 例1: if を使う関数（合格判定）

```python
def is_pass(score):
    if score >= 60:
        return "合格"
    else:
        return "不合格"

print(is_pass(78))
print(is_pass(42))
```

### 例2: for を使う関数（合計を計算）

```python
def calc_total(values):
    total = 0
    for v in values:
        total += v
    return total

scores = [70, 85, 90]
print(calc_total(scores))
```

### 例3: 中級（しきい値以上の予測だけ集める）

```python
def pick_high_confidence(preds, threshold=0.8):
    picked = []
    for p in preds:
        if p >= threshold:
            picked.append(p)
    return picked

preds = [0.12, 0.85, 0.47, 0.93]
print(pick_high_confidence(preds, 0.5))
```

### 例4: 中級（CVスコアの平均とベストfoldを返す）

```python
def summarize_cv(scores):
    if len(scores) == 0:
        return 0.0, -1

    total = 0.0
    best_score = -1.0
    best_idx = -1

    for idx, s in enumerate(scores):
        total += s
        if s > best_score:
            best_score = s
            best_idx = idx

    mean_score = total / len(scores)
    return mean_score, best_idx

fold_scores = [0.81, 0.84, 0.83, 0.80, 0.85]
mean_score, best_fold = summarize_cv(fold_scores)
print(mean_score, best_fold)
```

## 演習

!!! question "演習1"
    2乗を返す関数 `square(x)` を作ろう。

!!! question "演習2"
    リストの平均を返す関数 `mean(values)` を作ろう。

## まとめ

- まとまりのある処理は関数にすると読みやすい
- 同じ処理を何度も書かずに済む
