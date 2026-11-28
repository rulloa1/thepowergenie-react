import { ArrowRight, BatteryCharging, House, Sun } from 'lucide-react';
import './solar-energy-flow.css';

type Props = {
  phase: 'charging' | 'discharging';
  active: boolean;
};

export default function SolarEnergyFlow({ phase, active }: Props) {
  const charging = phase === 'charging';
  const Source = charging ? Sun : BatteryCharging;
  const Destination = charging ? BatteryCharging : House;

  return (
    <div
      className="solar-flow"
      data-phase={phase}
      data-active={active}
      role="img"
      aria-label={charging ? 'Electricity flows from the solar panels into the Powerwall' : 'Stored electricity flows from the Powerwall into the house'}
    >
      <span className="solar-flow__endpoint" aria-hidden="true">
        <Source />
        {charging ? 'Solar panels' : 'Powerwall'}
      </span>
      <span className="solar-flow__path" aria-hidden="true">
        <span className="solar-flow__track"><span /></span>
        <ArrowRight />
      </span>
      <span className="solar-flow__endpoint solar-flow__destination" aria-hidden="true">
        <Destination />
        {charging ? 'Powerwall' : 'Home'}
      </span>
    </div>
  );
}
