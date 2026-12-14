# output

AI 生成的页面放这里。

每个页面一个子目录：

```
output/
├── 付款申请详情/
│   ├── index.html       可交互原型
│   ├── vue/
│   │   └── PaymentDetail.vue
│   └── UI-REQUEST.md    缺口清单
└── 付款单列表/
    └── ...
```

## 检查

```bash
node ../check.js output/付款申请详情/index.html
```

## 注意

这个目录默认不进 git（见 `.gitignore`）。
如果你的页面需要版本管理，把 `.gitignore` 里的 `output/` 删掉。
