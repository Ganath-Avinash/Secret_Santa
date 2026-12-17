import HowItWorks from './HowItWorks';
import Privacy from './Privacy';
import Rules from './Rules';
import AwsStack from './AwsStack';
import Faq from './Faq';
import Closing from './Closing';

/** Phase 5 story sections. Ids in order: how, privacy, rules, aws, faq, start. */
export default function Story() {
  return (
    <>
      <HowItWorks />
      <Privacy />
      <Rules />
      <AwsStack />
      <Faq />
      <Closing />
    </>
  );
}
