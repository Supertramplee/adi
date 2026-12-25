import { ArrowUpRight, RotateCcw, ScanSearch } from 'lucide-react';
import { comparison, defaultThreshold, metrics, review, sampleId, useRun, type Outcome } from '../data';
import type { Focus } from '../workbenchState';
import './metrics.css';

interface Props {
  threshold: number;
  change: (n: number) => void;
  locate: (target: Focus) => void;
}
const matrix: Outcome[] = ['TP', 'FN', 'FP', 'TN'];

export default function Metrics({ threshold, change, locate }: Props) {
  const { defects, dataset, wafer } = useRun();
  const buckets = Array.from({ length: 20 }, (_, i) =>
    defects.filter((d) => d.score >= i * 5 && (i === 19 || d.score < (i + 1) * 5)),
  );
  const maxBucket = Math.max(...buckets.map((b) => b.length));
  const stats = metrics(defects, threshold);
  const mistakes = defects.filter((item) => ['FP', 'FN'].includes(review(item, threshold)));
  const entries = [
    ['准确率', stats.accuracy, '全部候选中判定正确的比例'],
    ['精确率', stats.precision, '模型检出中标注为缺陷的比例'],
    ['召回率', stats.recall, '标注缺陷中被模型检出的比例'],
    ['F1 分数', stats.f1, '精确率与召回率的调和平均数'],
  ];
  return (
    <section className="metrics-view">
      <div className="metrics-inner">
        <div className="rv-title">
          <div>
            <h2>评估指标</h2>
            <p>{dataset} · {wafer} · {defects.length} 个有标注候选</p>
          </div>
          <button className="rv-action" onClick={() => locate({ id: 1 })}>
            <ScanSearch size={15} />
            推理结果
          </button>
        </div>
        <div className="metric-threshold rv-panel">
          <div>
            <strong>模拟阈值</strong>
            <b>{threshold.toFixed(2)}</b>
          </div>
          <input
            aria-label="调整模拟阈值"
            type="range"
            min="0"
            max="100"
            step="1"
            value={threshold}
            onChange={(e) => change(Number(e.target.value))}
          />
          <button onClick={() => change(defaultThreshold)} title="恢复阈值 80.00">
            <RotateCcw size={14} />
            重置
          </button>
          <p>分数 ≥ 阈值判为异常。仅重算演示结果，配方保持不变。</p>
        </div>
        <div className="metric-kpis rv-panel">
          {entries.map(([name, value, desc]) => (
            <div key={name}>
              <span>{name}</span>
              <strong>{value}</strong>
              <small>{desc}</small>
            </div>
          ))}
        </div>
        <div className="metric-plots">
          <div className="rv-panel matrix-panel">
            <div className="rv-bar">
              <strong>混淆矩阵</strong>
              <span>选择格子查看候选</span>
            </div>
            <div className="metric-matrix">
              <span>标注 ↓ / 预测 →</span>
              <b>异常</b>
              <b>正常</b>
              <b>缺陷</b>
              {matrix.map((key, i) => {
                const match = defects.find((item) => review(item, threshold) === key);
                return (
                  <div key={key} className="matrix-value">
                    {i === 2 && <b>正常</b>}
                    <button
                      className={'matrix-' + key}
                      disabled={!match}
                      onClick={() => match && locate({ id: match.id, filter: key })}
                    >
                      <strong>{stats[key]}</strong>
                      {comparison[key]} · {key}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="rv-panel distribution-panel">
            <div className="rv-bar">
              <strong>异常分数分布</strong>
              <span className="rv-space" />
              <span>
                <i />
                标注缺陷
              </span>
              <span>
                <i />
                标注正常
              </span>
            </div>
            <div className="bar-chart">
              {buckets.map((bucket, i) => {
                const positive = bucket.filter((d) => d.labeled).length;
                return (
                  <div
                    key={i}
                    className="bar-slot"
                    title={`${i * 5}–${i * 5 + 5} 分 · ${positive} 个缺陷，${bucket.length - positive} 个正常`}
                  >
                    <span>{bucket.length || ''}</span>
                    <div style={{ height: ((bucket.length - positive) / maxBucket) * 84 + '%' }} />
                    <b style={{ height: (positive / maxBucket) * 84 + '%' }} />
                  </div>
                );
              })}
              <div className="threshold-line" style={{ left: threshold + '%' }}>
                <span style={{ left: threshold > 80 ? -56 : 4 }}>阈值 {threshold}</span>
              </div>
            </div>
            <div className="score-axis">
              {[0, 20, 40, 60, 80, 100].map((n) => (
                <span key={n}>{n}</span>
              ))}
            </div>
          </div>
        </div>
        <div className="rv-panel">
          <div className="rv-bar">
            <strong>待复核候选</strong>
            <span>
              {stats.FP} 个误报 · {stats.FN} 个漏报
            </span>
          </div>
          <div className="metric-review">
            {mistakes.map((item) => (
              <button key={item.id} onClick={() => locate({ id: item.id })}>
                <span className="mono">{sampleId(item.id)}</span>
                <span>{item.kind}</span>
                <span>{item.score.toFixed(2)} 分</span>
                <span className={'out-' + review(item, threshold)}>
                  {comparison[review(item, threshold)]}
                </span>
                <ArrowUpRight size={15} />
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
