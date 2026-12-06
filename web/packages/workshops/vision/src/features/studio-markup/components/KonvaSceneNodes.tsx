import React, { useEffect, useMemo, useState } from 'react';
import { Arrow, Circle, Ellipse, Group, Image as KonvaImage, Rect, Text } from 'react-konva';
import type Konva from 'konva';
import type {
  AnnotationItem,
  FloatingWatermarkItem,
  InlineEditTarget,
  PrivacyRegion,
  TiledWatermarkConfig,
} from '../types';
import {
  buildPrivacyRegionCanvas,
  measureTiledWatermarkMetrics,
} from '../services/markupExportService';

export const TiledWatermarkLayer: React.FC<{
  tiled: TiledWatermarkConfig;
  width: number;
  height: number;
}> = ({ tiled, width, height }) => {
  const { tiles, boxWidth } = useMemo(() => {
    if (!tiled.enabled || !tiled.text.trim()) return { tiles: [], boxWidth: 320 };
    const { textWidth, stepX, stepY } = measureTiledWatermarkMetrics(tiled);
    const diag = Math.hypot(width, height);
    const out: Array<{ x: number; y: number; key: string }> = [];
    for (let y = -diag; y <= diag; y += stepY) {
      for (let x = -diag; x <= diag; x += stepX) {
        out.push({ x, y, key: `${Math.round(x)}_${Math.round(y)}` });
      }
    }
    return { tiles: out, boxWidth: Math.max(320, Math.ceil(textWidth + 24)) };
  }, [tiled.enabled, tiled.text, tiled.fontSize, tiled.spacing, width, height]);

  if (tiles.length === 0) return null;
  return (
    <Group listening={false} clipX={0} clipY={0} clipWidth={width} clipHeight={height}>
      <Group x={width / 2} y={height / 2} rotation={tiled.angle} opacity={tiled.opacity}>
        {tiles.map((t) => (
          <Text
            key={t.key}
            x={t.x - boxWidth / 2}
            y={t.y - tiled.fontSize / 2}
            width={boxWidth}
            align="center"
            wrap="none"
            text={tiled.text}
            fontSize={tiled.fontSize}
            fontStyle="600"
            fill={tiled.color}
          />
        ))}
      </Group>
    </Group>
  );
};

export const PrivacyKonvaNode: React.FC<{
  sourceImg: HTMLImageElement;
  region: PrivacyRegion;
  onSelect: () => void;
  onUpdate: (patch: Partial<PrivacyRegion>) => void;
}> = ({ sourceImg, region, onSelect, onUpdate }) => {
  const patchCanvas = useMemo(
    () => buildPrivacyRegionCanvas(sourceImg, region),
    [sourceImg, region.x, region.y, region.width, region.height, region.kind, region.strength]
  );

  return (
    <KonvaImage
      id={region.id}
      name="selectable-node"
      image={patchCanvas}
      x={region.x}
      y={region.y}
      width={region.width}
      height={region.height}
      draggable
      onClick={onSelect}
      onTap={onSelect}
      onDragEnd={(e) => onUpdate({ x: Math.round(e.target.x()), y: Math.round(e.target.y()) })}
      onTransformEnd={(e) => {
        const node = e.target;
        const nextW = Math.max(12, Math.round(node.width() * Math.abs(node.scaleX())));
        const nextH = Math.max(12, Math.round(node.height() * Math.abs(node.scaleY())));
        node.scaleX(1);
        node.scaleY(1);
        node.rotation(0);
        onUpdate({ x: Math.round(node.x()), y: Math.round(node.y()), width: nextW, height: nextH });
      }}
    />
  );
};

export const FloatingWatermarkNode: React.FC<{
  item: FloatingWatermarkItem;
  isEditing: boolean;
  onSelect: () => void;
  onUpdate: (patch: Partial<FloatingWatermarkItem>) => void;
  onStartInlineEdit: (target: InlineEditTarget) => void;
}> = ({ item, isEditing, onSelect, onUpdate, onStartInlineEdit }) => {
  const [logoImg, setLogoImg] = useState<HTMLImageElement | null>(null);

  useEffect(() => {
    if (item.kind !== 'image' || !item.imageUrl) {
      setLogoImg(null);
      return;
    }
    const img = new Image();
    img.onload = () => setLogoImg(img);
    img.src = item.imageUrl;
  }, [item.kind, item.imageUrl]);

  // Center-anchored rotation strictly matches markupExportService Canvas 2D transform
  const common = {
    id: item.id,
    name: 'selectable-node',
    x: item.x + item.width / 2,
    y: item.y + item.height / 2,
    offsetX: item.width / 2,
    offsetY: item.height / 2,
    rotation: item.rotation,
    opacity: isEditing ? 0 : item.opacity,
    draggable: !isEditing,
    onClick: onSelect,
    onTap: onSelect,
    onDragEnd: (e: Konva.KonvaEventObject<DragEvent>) =>
      onUpdate({
        x: Math.round(e.target.x() - item.width / 2),
        y: Math.round(e.target.y() - item.height / 2),
      }),
    onTransformEnd: (e: Konva.KonvaEventObject<Event>) => {
      const node = e.target;
      const w = Math.max(20, Math.round(item.width * Math.abs(node.scaleX())));
      const h = Math.max(16, Math.round(item.height * Math.abs(node.scaleY())));
      const rot = Math.round(node.rotation());
      const cx = node.x();
      const cy = node.y();
      node.scaleX(1);
      node.scaleY(1);
      onUpdate({ x: Math.round(cx - w / 2), y: Math.round(cy - h / 2), width: w, height: h, rotation: rot });
    },
  };

  if (item.kind === 'image' && logoImg) {
    return <KonvaImage {...common} image={logoImg} width={item.width} height={item.height} />;
  }

  const triggerEdit = () => {
    onSelect();
    onStartInlineEdit({
      kind: 'watermark',
      id: item.id,
      text: item.text || '角标水印',
      x: item.x,
      y: item.y,
      width: item.width,
      height: item.height,
      fontSize: item.fontSize ?? 28,
      color: item.color ?? '#ffffff',
      align: 'center',
    });
  };

  return (
    <Text
      {...common}
      width={item.width}
      height={item.height}
      text={item.text || '角标水印'}
      fontSize={item.fontSize ?? 28}
      fontStyle="700"
      fill={item.color ?? '#ffffff'}
      align="center"
      verticalAlign="middle"
      onDblClick={triggerEdit}
      onDblTap={triggerEdit}
    />
  );
};

function transformArrowVector(
  item: AnnotationItem,
  node: Konva.Node
): { x: number; y: number; width: number; height: number } {
  const sx = node.scaleX();
  const sy = node.scaleY();
  const rad = (node.rotation() * Math.PI) / 180;
  const vx = item.width * sx;
  const vy = item.height * sy;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const rx = vx * cos - vy * sin;
  const ry = vx * sin + vy * cos;
  node.scaleX(1);
  node.scaleY(1);
  node.rotation(0);
  return { x: Math.round(node.x()), y: Math.round(node.y()), width: Math.round(rx), height: Math.round(ry) };
}

export const AnnotationKonvaNode: React.FC<{
  item: AnnotationItem;
  isEditing: boolean;
  onSelect: () => void;
  onUpdate: (patch: Partial<AnnotationItem>) => void;
  onStartInlineEdit: (target: InlineEditTarget) => void;
}> = ({ item, isEditing, onSelect, onUpdate, onStartInlineEdit }) => {
  const onDragEnd = (e: Konva.KonvaEventObject<DragEvent>) =>
    onUpdate({ x: Math.round(e.target.x()), y: Math.round(e.target.y()) });

  const onBoxTransformEnd = (e: Konva.KonvaEventObject<Event>) => {
    const node = e.target;
    const nextW = Math.max(10, Math.round(item.width * Math.abs(node.scaleX())));
    const nextH = Math.max(10, Math.round(item.height * Math.abs(node.scaleY())));
    node.scaleX(1);
    node.scaleY(1);
    node.rotation(0);
    onUpdate({ x: Math.round(node.x()), y: Math.round(node.y()), width: nextW, height: nextH });
  };

  if (item.kind === 'rect' || item.kind === 'highlight') {
    return (
      <Rect
        id={item.id}
        name="selectable-node"
        x={item.x}
        y={item.y}
        width={item.width}
        height={item.height}
        stroke={item.color}
        strokeWidth={item.strokeWidth}
        fill={item.kind === 'highlight' ? item.color : undefined}
        opacity={item.kind === 'highlight' ? 0.32 : 1}
        draggable
        onClick={onSelect}
        onTap={onSelect}
        onDragEnd={onDragEnd}
        onTransformEnd={onBoxTransformEnd}
      />
    );
  }
  if (item.kind === 'ellipse') {
    return (
      <Ellipse
        id={item.id}
        name="selectable-node"
        x={item.x + item.width / 2}
        y={item.y + item.height / 2}
        radiusX={Math.max(4, Math.abs(item.width / 2))}
        radiusY={Math.max(4, Math.abs(item.height / 2))}
        stroke={item.color}
        strokeWidth={item.strokeWidth}
        draggable
        onClick={onSelect}
        onTap={onSelect}
        onDragEnd={(e) =>
          onUpdate({ x: Math.round(e.target.x() - item.width / 2), y: Math.round(e.target.y() - item.height / 2) })
        }
        onTransformEnd={(e) => {
          const node = e.target;
          const nw = Math.max(10, Math.round(item.width * Math.abs(node.scaleX())));
          const nh = Math.max(10, Math.round(item.height * Math.abs(node.scaleY())));
          node.scaleX(1);
          node.scaleY(1);
          node.rotation(0);
          onUpdate({ x: Math.round(node.x() - nw / 2), y: Math.round(node.y() - nh / 2), width: nw, height: nh });
        }}
      />
    );
  }
  if (item.kind === 'arrow') {
    return (
      <Arrow
        id={item.id}
        name="selectable-node"
        x={item.x}
        y={item.y}
        points={[0, 0, item.width, item.height]}
        stroke={item.color}
        fill={item.color}
        strokeWidth={item.strokeWidth}
        pointerLength={Math.max(12, item.strokeWidth * 3.4)}
        pointerWidth={Math.max(10, item.strokeWidth * 2.8)}
        draggable
        onClick={onSelect}
        onTap={onSelect}
        onDragEnd={onDragEnd}
        onTransformEnd={(e) => onUpdate(transformArrowVector(item, e.target))}
      />
    );
  }
  if (item.kind === 'badge') {
    const r = Math.max(14, (item.fontSize ?? 18) * 0.9);
    return (
      <Group
        id={item.id}
        name="selectable-node"
        x={item.x}
        y={item.y}
        draggable
        onClick={onSelect}
        onTap={onSelect}
        onDragEnd={onDragEnd}
        onTransformEnd={(e) => {
          const node = e.target;
          const avgScale = (Math.abs(node.scaleX()) + Math.abs(node.scaleY())) / 2;
          const nextFont = Math.min(96, Math.max(12, Math.round((item.fontSize ?? 18) * avgScale)));
          node.scaleX(1);
          node.scaleY(1);
          node.rotation(0);
          onUpdate({ x: Math.round(node.x()), y: Math.round(node.y()), fontSize: nextFont });
        }}
      >
        <Circle radius={r} fill={item.color} stroke="#ffffff" strokeWidth={2} />
        <Text
          x={-r}
          y={-r}
          width={r * 2}
          height={r * 2}
          text={String(item.stepNumber ?? 1)}
          fontSize={Math.round(r * 1.05)}
          fontStyle="700"
          fill="#ffffff"
          align="center"
          verticalAlign="middle"
        />
      </Group>
    );
  }

  const triggerTextEdit = () => {
    onSelect();
    const fontSize = item.fontSize ?? 22;
    const estW = Math.max(120, (item.text?.length ?? 4) * fontSize * 0.95 + 24);
    onStartInlineEdit({
      kind: 'annotation',
      id: item.id,
      text: item.text || '标注文字',
      x: item.x,
      y: item.y,
      width: estW,
      height: Math.round(fontSize * 1.4),
      fontSize,
      color: item.color,
      align: 'left',
    });
  };

  return (
    <Text
      id={item.id}
      name="selectable-node"
      x={item.x}
      y={item.y}
      text={item.text || '标注文字'}
      fontSize={item.fontSize ?? 22}
      fontStyle="600"
      fill={item.color}
      visible={!isEditing}
      draggable={!isEditing}
      onClick={onSelect}
      onTap={onSelect}
      onDblClick={triggerTextEdit}
      onDblTap={triggerTextEdit}
      onDragEnd={onDragEnd}
      onTransformEnd={(e) => {
        const node = e.target;
        const avgScale = (Math.abs(node.scaleX()) + Math.abs(node.scaleY())) / 2;
        const nextFont = Math.min(144, Math.max(12, Math.round((item.fontSize ?? 22) * avgScale)));
        node.scaleX(1);
        node.scaleY(1);
        node.rotation(0);
        onUpdate({ x: Math.round(node.x()), y: Math.round(node.y()), fontSize: nextFont });
      }}
    />
  );
};
