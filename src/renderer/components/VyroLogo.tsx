import React from 'react';

interface VyroLogoProps {
  size?: 'sm' | 'md' | 'lg';
  privateMode?: boolean;
}

/**
 * Clean unboxed VYRO wordmark with zero boxes or borders around it.
 */
export const VyroLogo: React.FC<VyroLogoProps> = ({ size = 'md', privateMode = false }) => {
  const sizeClass =
    size === 'lg' ? 'text-[30px] tracking-[0.26em]' : size === 'sm' ? 'text-[17px] tracking-[0.2em]' : 'text-[21px] tracking-[0.24em]';
  return (
    <span
      className={`font-display font-bold select-none bg-clip-text text-transparent ${sizeClass}`}
      style={{
        backgroundImage: privateMode
          ? 'linear-gradient(135deg, #F5F3FF 0%, #DDD6FE 45%, #A5F3FC 100%)'
          : 'linear-gradient(135deg, #FFFFFF 0%, #D4D4D8 48%, #A1A1AA 100%)',
      }}
    >
      VYRO
    </span>
  );
};

interface PlasmaOrbProps {
  size?: number;
  paused?: boolean;
}

/**
 * 3D Privacy Plasma Orb: liquid-chrome sphere + dual counter-rotating orbital energy rings + prism particles.
 * Switches smoothly to reactive amber when shields are paused.
 */
export const PlasmaOrb3D: React.FC<PlasmaOrbProps> = ({ size = 64, paused = false }) => {
  const ringStroke = paused ? 'rgba(251, 191, 36, 0.72)' : 'rgba(165, 243, 252, 0.68)';
  const ringStroke2 = paused ? 'rgba(245, 158, 11, 0.5)' : 'rgba(221, 214, 254, 0.58)';
  const coreBg = paused
    ? 'radial-gradient(circle at 32% 28%, #FEF3C7 0%, #F59E0B 34%, #78350F 74%, #1C1917 100%)'
    : 'radial-gradient(circle at 32% 28%, #FFFFFF 0%, #E4E4E7 26%, #71717A 58%, #18181B 88%, #09090B 100%)';

  return (
    <div
      className="relative flex items-center justify-center shrink-0 select-none"
      style={{ width: size, height: size, perspective: '600px' }}
      aria-hidden="true"
    >
      {/* Subtle caustic glow */}
      <div
        className="absolute inset-1 rounded-full blur-md opacity-45"
        style={{
          background: paused
            ? 'radial-gradient(circle, rgba(245,158,11,0.55) 0%, transparent 72%)'
            : 'radial-gradient(circle, rgba(165,243,252,0.4) 0%, rgba(221,214,254,0.22) 48%, transparent 74%)',
        }}
      />

      {/* Orbital Ring 1 */}
      <div
        className="vyro-ring-cw absolute inset-0 rounded-full pointer-events-none"
        style={{
          border: `1.5px solid ${ringStroke}`,
          boxShadow: `0 0 10px ${paused ? 'rgba(251,191,36,0.25)' : 'rgba(165,243,252,0.25)'}`,
        }}
      />

      {/* Orbital Ring 2 */}
      <div
        className="vyro-ring-ccw absolute inset-[3px] rounded-full pointer-events-none"
        style={{
          border: `1px solid ${ringStroke2}`,
        }}
      />

      {/* Orbiting prism particles */}
      <div className="vyro-particle-orbit absolute inset-0 pointer-events-none">
        <span
          className="absolute top-0 left-1/2 -translate-x-1/2 w-1.5 h-1.5 rounded-full"
          style={{ backgroundColor: paused ? '#FDE68A' : '#A5F3FC' }}
        />
        <span
          className="absolute bottom-1 right-1 w-1 h-1 rounded-full"
          style={{ backgroundColor: paused ? '#F59E0B' : '#FBCFE8' }}
        />
      </div>

      {/* Liquid Chrome Core Sphere */}
      <div
        className="vyro-orb-float rounded-full relative"
        style={{
          width: Math.round(size * 0.56),
          height: Math.round(size * 0.56),
          background: coreBg,
          boxShadow: paused
            ? 'inset -4px -5px 10px rgba(0,0,0,0.65), 0 0 14px rgba(245,158,11,0.35)'
            : 'inset -4px -5px 10px rgba(0,0,0,0.72), inset 2px 2px 5px rgba(255,255,255,0.85), 0 0 14px rgba(221,214,254,0.22)',
        }}
      />
    </div>
  );
};
