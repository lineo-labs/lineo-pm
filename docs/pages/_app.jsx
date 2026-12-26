import { ScrollLine } from '../components/ScrollLine';
import '../styles/lineo-theme.css';
import '../styles/feature-cards.css';

export default function App({ Component, pageProps }) {
  return (
    <>
      <Component {...pageProps} />
      <ScrollLine />
    </>
  );
}
