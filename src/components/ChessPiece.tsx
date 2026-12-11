import React from 'react';
import { Color, VisiblePieceType } from '../chess/types.ts';

interface ChessPieceProps {
  type: VisiblePieceType;
  color: Color;
  isStand?: boolean;
  className?: string;
}

export const ChessPiece: React.FC<ChessPieceProps> = ({
  type,
  color,
  isStand = false,
  className = 'w-full h-full',
}) => {
  const isWhite = color === 'w';
  const fill = isStand
    ? isWhite
      ? '#EDE9FE'
      : '#3B0764'
    : isWhite
    ? '#FAF6EE'
    : '#1E232A';
  const stroke = isStand
    ? isWhite
      ? '#5B21B6'
      : '#DDD6FE'
    : isWhite
    ? '#261E18'
    : '#E2DBD0';
  const detail = isStand
    ? isWhite
      ? '#6D28D9'
      : '#C4B5FD'
    : isWhite
    ? '#261E18'
    : '#C9C0B3';
  const highlight = isWhite ? '#FFFFFF' : '#323A45';

  if (type === 'hidden') {
    return (
      <svg viewBox="0 0 45 45" className={className} aria-hidden="true">
        <g fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path
            d="M22.5 7 C15.5 9.5 11.5 14 11.5 22 C11.5 30 16.5 35.5 22.5 38 C28.5 35.5 33.5 30 33.5 22 C33.5 14 29.5 9.5 22.5 7 Z"
            fill={fill}
            stroke={stroke}
            strokeWidth="1.8"
          />
          <path
            d="M22.5 11 C17.5 13 15 16.5 15 22 C15 27.8 18.4 31.8 22.5 34 C26.6 31.8 30 27.8 30 22 C30 16.5 27.5 13 22.5 11 Z"
            fill={highlight}
            opacity="0.55"
          />
          <path
            d="M19.8 19.2 C19.8 17.3 21.1 16 22.7 16 C24.4 16 25.5 17.2 25.5 18.7 C25.5 20.3 23.8 21 22.8 22.1 C22.4 22.5 22.4 23.1 22.4 23.8"
            stroke={detail}
            strokeWidth="2"
          />
          <circle cx="22.4" cy="27.2" r="1.2" fill={detail} />
        </g>
      </svg>
    );
  }

  switch (type) {
    case 'k':
      return (
        <svg viewBox="0 0 45 45" className={className} aria-hidden="true">
          <g fill="none" fillRule="evenodd" stroke={stroke} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M22.5,11.63 L22.5,6" stroke={stroke} strokeWidth="1.8" />
            <path d="M20,8 L25,8" stroke={stroke} strokeWidth="1.8" />
            <path
              d="M22.5,25 C22.5,25 27,17.5 25.5,14.5 C25.5,14.5 24.5,12 22.5,12 C20.5,12 19.5,14.5 19.5,14.5 C18,17.5 22.5,25 22.5,25"
              fill={fill}
            />
            <path
              d="M11.5,37 C17,40.5 27,40.5 32.5,37 L32.5,30 C32.5,30 41.5,25.5 38.5,19.5 C34.5,13 25,16 22.5,23.5 L22.5,27 L22.5,23.5 C19,16 9.5,13 6.5,19.5 C3.5,25.5 11.5,29.5 11.5,29.5 L11.5,37 z"
              fill={fill}
            />
            <path d="M11.5,30 C17,27 27,27 32.5,30" stroke={detail} />
            <path d="M11.5,33.5 C17,30.5 27,30.5 32.5,33.5" stroke={detail} />
            <path d="M11.5,37 C17,34 27,34 32.5,37" stroke={detail} />
          </g>
        </svg>
      );

    case 'q':
      return (
        <svg viewBox="0 0 45 45" className={className} aria-hidden="true">
          <g fill={fill} fillRule="evenodd" stroke={stroke} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="6" cy="12" r="2.2" />
            <circle cx="14" cy="9" r="2.2" />
            <circle cx="22.5" cy="8" r="2.2" />
            <circle cx="31" cy="9" r="2.2" />
            <circle cx="39" cy="12" r="2.2" />
            <path
              d="M9,26 C17.5,24.5 30,24.5 36,26 L38.5,13.5 L31,25 L30.7,10.9 L25.5,24.5 L22.5,10 L19.5,24.5 L14.3,10.9 L14,25 L6.5,13.5 L9,26 z"
              strokeLinecap="butt"
            />
            <path d="M9,26 C9,28 10.5,28 11.5,30 C12.5,31.5 12.5,31 12,33.5 C10.5,34.5 10.5,36 10.5,36 C9,37.5 11,38.5 11,38.5 C17.5,39.5 27.5,39.5 34,38.5 C34,38.5 35.5,37.5 34,36 C34,36 34.5,34.5 33,33.5 C32.5,31 32.5,31.5 33.5,30 C34.5,28 36,28 36,26 C27.5,24.5 17.5,24.5 9,26 z" />
            <path d="M11.5,30 C15,29 30,29 33.5,30" fill="none" stroke={detail} />
            <path d="M12,33.5 C18,32.5 27,32.5 33,33.5" fill="none" stroke={detail} />
          </g>
        </svg>
      );

    case 'r':
      return (
        <svg viewBox="0 0 45 45" className={className} aria-hidden="true">
          <g fill={fill} fillRule="evenodd" stroke={stroke} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M9,39 L36,39 L36,36 L9,36 L9,39 z" strokeLinecap="butt" />
            <path d="M12,36 L12,32 L33,32 L33,36 L12,36 z" strokeLinecap="butt" />
            <path d="M11,14 L11,9 L15,9 L15,11 L20,11 L20,9 L25,9 L25,11 L30,11 L30,9 L34,9 L34,14" strokeLinecap="butt" />
            <path d="M34,14 L31,17 L14,17 L11,14" />
            <path d="M31,17 L31,29.5 L14,29.5 L14,17" strokeLinecap="butt" />
            <path d="M31,29.5 L32.5,32 L12.5,32 L14,29.5" />
            <path d="M11,14 L34,14" fill="none" stroke={detail} />
          </g>
        </svg>
      );

    case 'b':
      return (
        <svg viewBox="0 0 45 45" className={className} aria-hidden="true">
          <g fill="none" fillRule="evenodd" stroke={stroke} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <g fill={fill} strokeLinecap="butt">
              <path d="M9,36 C12.39,35.03 19.11,36.43 22.5,34 C25.89,36.43 32.61,35.03 36,36 C36,36 37.65,36.54 39,38 C38.32,38.97 37.35,38.99 36,38.5 C32.61,37.53 25.89,38.96 22.5,37.5 C19.11,38.96 12.39,37.53 9,38.5 C7.646,38.99 6.677,38.97 6,38 C7.354,36.06 9,36 9,36 z" />
              <path d="M15,32 C17.5,34.5 27.5,34.5 30,32 C30.5,30.5 30,30 30,30 C30,27.5 27.5,26 27.5,26 C33,24.5 33.5,14.5 22.5,10.5 C11.5,14.5 12,24.5 17.5,26 C17.5,26 15,27.5 15,30 C15,30 14.5,30.5 15,32 z" />
              <circle cx="22.5" cy="8" r="2.2" />
            </g>
            <path d="M17.5,26 L27.5,26 M15,30 L30,30 M22.5,15.5 L22.5,20.5 M20,18 L25,18" stroke={detail} strokeLinejoin="miter" />
          </g>
        </svg>
      );

    case 'n':
      return (
        <svg viewBox="0 0 45 45" className={className} aria-hidden="true">
          <g fill="none" fillRule="evenodd" stroke={stroke} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M 22,10 C 32.5,11 38.5,18 38,39 L 15,39 C 15,30 25,32.5 23,18" fill={fill} />
            <path d="M 24,18 C 24.38,20.91 18.45,25.37 16,27 C 13,29 13.18,31.34 11,31 C 9.958,30.06 12.41,27.96 11,28 C 10,28 11.19,29.23 10,30 C 9,30 5.997,31 6,26 C 6,24 12,14 12,14 C 12,14 13.89,12.1 14,10.5 C 13.27,9.506 13.5,8.5 13.5,7.5 C 14.5,6.5 16.5,10 16.5,10 L 18.5,10 C 18.5,10 19.28,8.008 21,7 C 22,7 22,10 22,10" fill={fill} />
            <circle cx="15.2" cy="15.5" r="0.9" fill={detail} stroke={detail} />
            <path d="M 9.5,25.5 A 0.5,0.5 0 1 1 8.5,25.5 A 0.5,0.5 0 1 1 9.5,25.5 z" fill={detail} stroke={detail} />
          </g>
        </svg>
      );

    case 'p':
      return (
        <svg viewBox="0 0 45 45" className={className} aria-hidden="true">
          <path
            d="M 22.5,9 C 19.5,9 17.5,11 17.5,14 C 17.5,15.8 18.4,17.4 19.7,18.3 C 16.5,20 14.5,23.2 14.5,27 C 14.5,29.1 15.4,31 16.8,32.5 C 13.5,33.8 11,36.2 11,39 L 34,39 C 34,36.2 31.5,33.8 28.2,32.5 C 29.6,31 30.5,29.1 30.5,27 C 30.5,23.2 28.5,20 25.3,18.3 C 26.6,17.4 27.5,15.8 27.5,14 C 27.5,11 25.5,9 22.5,9 z"
            fill={fill}
            stroke={stroke}
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
      );
  }
};
