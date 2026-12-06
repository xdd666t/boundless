import React from 'react';
import { Circle, Group, Rect, Text } from 'react-konva';
import type { SceneContext } from 'konva/lib/Context';
import type { MockupConfig, MockupLayoutMetrics } from '../types';
import {
  computeLinearGradientPoints,
  resolveMockupAppearance,
} from '../services/adaptiveMockupPalette';

export function clipKonvaRoundedRect(
  ctx: SceneContext,
  w: number,
  h: number,
  radius: number
): void {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(r, 0);
  ctx.arcTo(w, 0, w, h, r);
  ctx.arcTo(w, h, 0, h, r);
  ctx.arcTo(0, h, 0, 0, r);
  ctx.arcTo(0, 0, w, 0, r);
  ctx.closePath();
}

export const MockupBackdropGroup: React.FC<{
  mockup: MockupConfig;
  layout: MockupLayoutMetrics;
  recommendedTheme: 'light' | 'dark';
}> = ({ mockup, layout, recommendedTheme }) => {
  if (!mockup.enabled) return null;
  const app = resolveMockupAppearance(mockup, recommendedTheme);
  const pts = computeLinearGradientPoints(layout.totalWidth, layout.totalHeight, app.angleDeg);

  return (
    <Group listening={false}>
      <Rect
        x={0}
        y={0}
        width={layout.totalWidth}
        height={layout.totalHeight}
        fillLinearGradientStartPoint={{ x: pts.x0, y: pts.y0 }}
        fillLinearGradientEndPoint={{ x: pts.x1, y: pts.y1 }}
        fillLinearGradientColorStops={[0, app.stops[0], 1, app.stops[1]]}
      />
      <Rect
        x={layout.frameX}
        y={layout.frameY}
        width={layout.frameWidth}
        height={layout.frameHeight}
        cornerRadius={mockup.borderRadius}
        fill={app.frameBaseFill}
        shadowColor="rgba(15, 23, 42, 0.36)"
        shadowBlur={mockup.shadowBlur * 1.4}
        shadowOffsetY={Math.round(mockup.shadowBlur * 0.45)}
      />
    </Group>
  );
};

export const MockupTitleBarNodes: React.FC<{
  mockup: MockupConfig;
  layout: MockupLayoutMetrics;
  recommendedTheme: 'light' | 'dark';
}> = ({ mockup, layout, recommendedTheme }) => {
  if (!mockup.enabled || layout.titleBarHeight <= 0) return null;
  const app = resolveMockupAppearance(mockup, recommendedTheme);
  const dotR = Math.max(4.5, layout.titleBarHeight * 0.16);
  const cy = layout.titleBarHeight / 2;
  const barW = Math.min(layout.frameWidth * 0.48, 360);
  const barH = layout.titleBarHeight * 0.56;
  const barX = (layout.frameWidth - barW) / 2;
  const barY = (layout.titleBarHeight - barH) / 2;

  return (
    <Group listening={false}>
      <Rect x={0} y={0} width={layout.frameWidth} height={layout.titleBarHeight} fill={app.barFill} />
      <Rect x={0} y={layout.titleBarHeight - 1} width={layout.frameWidth} height={1} fill={app.barBorder} />
      {(['#ef4444', '#f59e0b', '#22c55e'] as const).map((color, idx) => (
        <Circle key={color} x={18 + idx * (dotR * 3.1)} y={cy} radius={dotR} fill={color} />
      ))}
      {mockup.frameStyle === 'browser' && (
        <Group>
          <Rect x={barX} y={barY} width={barW} height={barH} cornerRadius={barH / 2} fill={app.pillFill} />
          <Text
            x={barX + 12}
            y={0}
            width={Math.max(24, barW - 24)}
            height={layout.titleBarHeight}
            text={mockup.browserUrl || 'preview.local'}
            fontSize={Math.max(11, Math.round(barH * 0.56))}
            fill={app.textFill}
            align="center"
            verticalAlign="middle"
            wrap="none"
            ellipsis={true}
          />
        </Group>
      )}
    </Group>
  );
};
