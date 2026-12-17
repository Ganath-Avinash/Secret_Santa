import { Link } from 'react-router-dom';
import { Page } from '../../components';

const PARTS = [
  ['Amazon Cognito', 'Handles sign-up, sign-in and password resets. The app never stores your password.'],
  ['Amazon API Gateway and AWS Lambda', 'API Gateway receives each request and checks who sent it. Lambda functions run the logic, including the draw.'],
  ['Amazon DynamoDB', 'Stores groups, members, wishlists and encrypted matches.'],
  ['AWS KMS', 'Holds the key that encrypts addresses and matches before they reach the database.'],
  ['Amazon SES and Amazon S3', 'Planned for later. SES will send email and S3 will store images.'],
] as const;

export default function About() {
  return (
    <Page title="How this app is built" lead="Everything runs on AWS in one Region. Here is what each service does.">
      <ul className="divide-y divide-line border-y border-line">
        {PARTS.map(([name, job]) => (
          <li key={name} className="grid gap-1 py-6 sm:grid-cols-3 sm:gap-8">
            <h2 className="text-[19px] font-semibold tracking-tight">{name}</h2>
            <p className="text-[17px] text-muted sm:col-span-2">{job}</p>
          </li>
        ))}
      </ul>

      <section aria-labelledby="privacy" className="mt-16">
        <h2 id="privacy" className="text-[28px] font-semibold tracking-tight sm:text-[34px]">What stays private</h2>
        <p className="mt-4 max-w-2xl text-[17px]">
          Nobody gets a list of matches through the app. That includes the organiser. Each person can read only their own match.
        </p>
        <p className="mt-4 max-w-2xl text-[17px]">
          One limit applies. Matches are encrypted, but the draw function has to read them to do its work. A person with administrator access to the AWS account could in principle decrypt the data. We do not read it, and our logs never record matches.
        </p>
        <p className="mt-8"><Link to="/sign-up" className="text-accent hover:underline">Create an account</Link></p>
      </section>
    </Page>
  );
}
