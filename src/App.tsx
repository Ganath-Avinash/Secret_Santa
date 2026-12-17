import { WeatherProvider } from './weather';
import CanvasStage from './canvas/CanvasStage';
import Nav from './sections/hero/Nav';
import Hero from './sections/hero/Hero';
import Story from './sections/story';
import { Fx } from './fx';

export default function App() {
  return (
    <WeatherProvider>
      <a href="#main" className="skip-link">Skip to content</a>
      <Nav />
      <main id="main" className="relative isolate">
        <CanvasStage />
        <Hero />
        <Story />
        <Fx />
      </main>
      <footer className="section bg-ink text-snow">
        <div className="wrap label">Secret Santa, Sorted. Built for the AWS Winter Hacks.</div>
      </footer>
    </WeatherProvider>
  );
}
