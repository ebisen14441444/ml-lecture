# クラス

## ゴール

- クラスとインスタンスの違いを説明できる
- 属性とメソッドを定義できる

## サンプルコード

```python
class Dog:
    def __init__(self, name):
        self.name = name

    def bark(self):
        print(self.name + " : ワン")

poti = Dog("ポチ")
poti.bark()
```

## 一層パーセプトロンの最小例

```python
class Perceptron:
    def __init__(self, w, b):
        self.w = w
        self.b = b

    def predict(self, x):
        s = 0
        for wi, xi in zip(self.w, x):
            s += wi * xi
        s += self.b
        return 1 if s >= 0 else 0

model = Perceptron([0.4, -0.2], 0.1)
print(model.predict([1.0, 2.0]))
```

## 演習

!!! question "演習"
    `Cat` クラスを作り、名前を表示するメソッドを1つ追加しよう。

## まとめ

- クラスはデータと処理をまとめる仕組み
- 機械学習モデルの表現に向いている
