import React, { forwardRef } from 'react';
import {
  getStencilCoordinates,
  RectangleStencil,
  StencilWrapper,
} from 'react-advanced-cropper';

type RectStencilProps = React.ComponentProps<typeof RectangleStencil>;
type RectStencilHandle = React.ComponentRef<typeof RectangleStencil>;

export interface IdPhotoStencilProps extends RectStencilProps {
  showPortraitGuide?: boolean;
}

export const IdPhotoPortraitStencil: React.ForwardRefExoticComponent<
  IdPhotoStencilProps & React.RefAttributes<unknown>
> = forwardRef<RectStencilHandle, IdPhotoStencilProps>(
  ({ showPortraitGuide = false, ...rest }, ref) => {
    const state = rest.cropper.getState();
    const stencilBox = showPortraitGuide && state ? getStencilCoordinates(state) : null;

    return (
      <>
        <RectangleStencil ref={ref} {...rest} />
        {stencilBox && (
          <StencilWrapper
            width={stencilBox.width}
            height={stencilBox.height}
            left={stencilBox.left}
            top={stencilBox.top}
            transitions={rest.cropper.getTransitions()}
            className="pointer-events-none z-10"
          >
            <svg
              data-testid="id-photo-portrait-guide"
              viewBox="0 0 100 140"
              preserveAspectRatio="none"
              aria-hidden="true"
              className="pointer-events-none h-full w-full"
            >
              {/* Head crown safety line (~10% top margin) */}
              <line
                x1="14"
                y1="14"
                x2="86"
                y2="14"
                stroke="rgba(255,255,255,0.55)"
                strokeWidth="0.7"
                strokeDasharray="3 2.5"
              />
              {/* Eye-level alignment guide */}
              <line
                x1="22"
                y1="52"
                x2="78"
                y2="52"
                stroke="rgba(56,189,248,0.65)"
                strokeWidth="0.65"
                strokeDasharray="2.5 2.5"
              />
              {/* Head oval */}
              <ellipse
                cx="50"
                cy="49"
                rx="22"
                ry="29"
                fill="none"
                stroke="rgba(255,255,255,0.72)"
                strokeWidth="1.15"
                strokeDasharray="4 3"
              />
              {/* Neck and shoulders */}
              <path
                d="M 10 138 C 12 108, 25 96, 39 92 L 39 78 M 90 138 C 88 108, 75 96, 61 92 L 61 78"
                fill="none"
                stroke="rgba(255,255,255,0.72)"
                strokeWidth="1.15"
                strokeLinecap="round"
                strokeDasharray="4 3"
              />
            </svg>
          </StencilWrapper>
        )}
      </>
    );
  }
);

IdPhotoPortraitStencil.displayName = 'IdPhotoPortraitStencil';
