# Pandas

## ゴール

- DataFrameの基本操作を行える
- CSVの読み込みと簡単な集計ができる

## Pandasとは

Pandasは、表形式データを扱うためのPythonライブラリです。

## サンプルコード

```python
import pandas as pd

df = pd.DataFrame(
    {
        "name": ["A", "B", "C"],
        "score": [80, 65, 90],
    }
)

print(df)
print(df["score"].mean())
```

## CSV読み込み

```python
import pandas as pd

df = pd.read_csv("sample.csv")
print(df.head())
```

## 演習

!!! question "演習1"
    score が 70 以上の行だけを抽出しよう。

!!! question "演習2"
    列 score の平均値と最大値を表示しよう。

## まとめ

- `read_csv` でデータを読み込む
- 列選択、条件抽出、集計が基本操作
