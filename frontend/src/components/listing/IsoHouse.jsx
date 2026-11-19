const point = (x, y, z) => `${(300 + (x - y) * 0.866).toFixed(1)},${(170 + (x + y) * 0.5 - z).toFixed(1)}`

function Box({ x, y, z = 0, w, d, h, top, left, right }) {
  return (
    <g>
      <polygon points={[point(x, y + d, z), point(x + w, y + d, z), point(x + w, y + d, z + h), point(x, y + d, z + h)].join(' ')} fill={left} />
      <polygon points={[point(x + w, y, z), point(x + w, y + d, z), point(x + w, y + d, z + h), point(x + w, y, z + h)].join(' ')} fill={right} />
      <polygon points={[point(x, y, z + h), point(x + w, y, z + h), point(x + w, y + d, z + h), point(x, y + d, z + h)].join(' ')} fill={top} />
    </g>
  )
}

const WOOD = { top: '#e9c28f', left: '#c99b63', right: '#d8ae78' }
const WHITE = { top: '#ffffff', left: '#e6e1da', right: '#f3efe9' }
const WALL = { top: '#ffffff', left: '#efe8e0', right: '#f6f0e9' }
const BLUE = { top: '#4190b5', left: '#2c6d8c', right: '#357fa2' }
const OAK = { top: '#c98f58', left: '#9c6a3c', right: '#b47c49' }

function WindowOnBackWall({ x, z, w, h }) {
  return <polygon points={[point(x, 0, z), point(x + w, 0, z), point(x + w, 0, z + h), point(x, 0, z + h)].join(' ')} fill="#cfe6f1" stroke="#5b5550" strokeWidth="3" />
}

const SIDING = { top: '#3b4252', left: '#e8e5e0', right: '#f6f4f0' }
const ROOF = { top: '#3b4252', left: '#2d3340', right: '#343b49' }

function FrontWindow({ x, y, z, w, h }) {
  return <polygon points={[point(x, y, z), point(x + w, y, z), point(x + w, y, z + h), point(x, y, z + h)].join(' ')} fill="#f4d9a6" stroke="#3b4252" strokeWidth="3" />
}

function SideWindow({ x, y, z, d, h, fill = '#f4d9a6' }) {
  return <polygon points={[point(x, y, z), point(x, y + d, z), point(x, y + d, z + h), point(x, y, z + h)].join(' ')} fill={fill} stroke="#3b4252" strokeWidth="3" />
}

function Bush({ x, y }) {
  const [cx, cy] = point(x, y, 12).split(',')
  return <ellipse cx={cx} cy={cy} rx="20" ry="15" fill="#7da35a" />
}

/** The finished home, shown when the owner reaches the last stage of the listing. */
export function IsoExterior({ className = '' }) {
  return (
    <svg viewBox="0 0 600 520" className={className} role="img" aria-hidden="true">
      <polygon points={[point(-10, 310, -2), point(290, 310, -2), point(290, -10, -2)].join(' ')} fill="#dfe7ef" opacity=".7" />
      <ellipse cx="455" cy="150" rx="60" ry="70" fill="#8fb36a" />
      <Box x={20} y={0} w={240} d={130} h={190} {...SIDING} />
      <Box x={10} y={-8} z={190} w={260} d={146} h={8} {...ROOF} />
      <FrontWindow x={60} y={130} z={112} w={150} h={58} />
      <SideWindow x={260} y={30} z={30} d={32} h={140} />
      <Box x={20} y={130} w={240} d={150} h={92} {...SIDING} />
      <Box x={10} y={124} z={92} w={260} d={168} h={8} {...ROOF} />
      <FrontWindow x={50} y={280} z={24} w={38} h={52} />
      <FrontWindow x={120} y={280} z={24} w={38} h={52} />
      <FrontWindow x={190} y={280} z={24} w={38} h={52} />
      <SideWindow x={260} y={170} z={0} d={36} h={72} fill="#fff4dc" />
      <Bush x={60} y={305} /><Bush x={140} y={305} /><Bush x={220} y={305} /><Bush x={290} y={130} />
    </svg>
  )
}

/** A small cut-away home. The furnished version marks the step where owners describe what their place offers. */
export default function IsoHouse({ furnished = false, className = '' }) {
  const steps = [0, 1, 2, 3, 4, 5]
  return (
    <svg viewBox="0 0 600 520" className={className} role="img" aria-hidden="true">
      <polygon points={[point(10, 320, -14), point(340, 320, -14), point(340, 10, -14)].join(' ')} fill="#dfe7ef" opacity=".7" />
      <Box x={0} y={0} z={-12} w={300} d={300} h={12} {...WOOD} />
      <Box x={-8} y={-8} w={8} d={308} h={210} {...WALL} />
      <Box x={0} y={-8} w={300} d={8} h={210} {...WALL} />
      <WindowOnBackWall x={150} z={70} w={55} h={105} />
      <WindowOnBackWall x={220} z={70} w={55} h={105} />
      {furnished && <Box x={150} y={0} w={130} d={24} h={52} {...OAK} />}
      <Box x={150} y={120} z={0} w={120} d={110} h={1} top="#f1ece3" left="#ddd6c9" right="#e7e0d4" />
      <Box x={0} y={0} z={112} w={118} d={176} h={9} {...WOOD} />
      <Box x={112} y={0} w={7} d={176} h={112} {...WHITE} />
      <Box x={14} y={22} z={121} w={76} d={100} h={14} {...WHITE} />
      <Box x={14} y={22} z={135} w={76} d={24} h={7} top="#dfeaf0" left="#c6d6df" right="#d3e1e8" />
      <Box x={14} y={84} z={135} w={76} d={38} h={3} top={furnished ? '#e9884f' : '#4190b5'} left="#b9653a" right="#cf7443" />
      {steps.map((i) => <Box key={i} x={100 - i * 15} y={178} w={15} d={38} h={18 * (i + 1)} {...OAK} />)}
      <Box x={170} y={30} w={62} d={62} h={44} top="#f7f4ef" left="#b8ad9f" right="#cfc5b8" />
      {furnished && <ellipse cx={point(201, 61, 86).split(',')[0]} cy={point(201, 61, 86).split(',')[1]} rx="16" ry="10" fill="#e8627a" />}
      <Box x={196} y={170} w={70} d={26} h={44} {...BLUE} />
      <Box x={176} y={140} w={92} d={32} h={24} {...BLUE} />
      <Box x={176} y={124} w={14} d={70} h={34} {...BLUE} />
      <Box x={254} y={124} w={14} d={70} h={34} {...BLUE} />
      <Box x={198} y={232} w={54} d={34} h={24} {...OAK} />
      {furnished && (
        <>
          <Box x={270} y={254} w={20} d={20} h={24} top="#7a5a3d" left="#5e452f" right="#6c5037" />
          <ellipse cx={point(280, 264, 58).split(',')[0]} cy={point(280, 264, 58).split(',')[1]} rx="24" ry="30" fill="#5f9e6e" />
        </>
      )}
    </svg>
  )
}
