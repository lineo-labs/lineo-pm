import { ScrollLine } from '../components/ScrollLine';
import '../styles/lineo-theme.css';
import '../styles/feature-cards.css';
import '../styles/shots.css';

export default function App({ Component, pageProps }) {
  return (
    <>
      <Component {...pageProps} />
      <ScrollLine />
    </>
  );
}
