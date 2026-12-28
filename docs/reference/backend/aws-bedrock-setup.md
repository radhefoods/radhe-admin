# Amazon Bedrock setup for the AI chatbot

This guide gives the API the right to ask a language model at Amazon Bedrock, which is what the [AI chatbot](../features/chatbot.md) of the shop answers with. It takes about twenty minutes. Until it is done the chatbot stays off: the shop shows no chat button and nothing is sent to AWS.

Sources, read on 2026-12-28:

- [Amazon Nova Micro: model card](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-nova-micro.html) (model id, inference profiles, Regions, what the model supports)
- [Prerequisites for inference profiles](https://docs.aws.amazon.com/bedrock/latest/userguide/inference-profiles-prereq.html) (the IAM policy)
- [Supported Regions and models for inference profiles](https://docs.aws.amazon.com/bedrock/latest/userguide/inference-profiles-support.html) (service control policies and destination Regions)
- [Access Amazon Bedrock foundation models](https://docs.aws.amazon.com/bedrock/latest/userguide/model-access.html)
- [Data protection](https://docs.aws.amazon.com/bedrock/latest/userguide/data-protection.html), [abuse detection](https://docs.aws.amazon.com/bedrock/latest/userguide/abuse-detection.html), [Amazon Bedrock FAQs](https://aws.amazon.com/bedrock/faqs/)
- [Tool use with Amazon Nova](https://docs.aws.amazon.com/nova/latest/userguide/tool-use.html)
- The AWS price list for Amazon Bedrock in `eu-central-1`, published 2026-12-23

> **Not yet tested against Amazon Bedrock.** The IAM user of the API has no right to call Bedrock yet, so no request was sent to it while this was built. The code is tested against a stand-in for the model, and the request has the shape the Converse API documents. Step 6 sends the first real question and tells you whether the setup works.

---

## What is used

| | |
| --- | --- |
| Model | **Amazon Nova Micro** (`amazon.nova-micro-v1:0`): text only, the cheapest and fastest model of the Nova family, with tool use |
| How it is called | The Converse API of Bedrock, through the **EU inference profile `eu.amazon.nova-micro-v1:0`** |
| Region of the API calls | `eu-central-1` (Frankfurt), the Region of everything else of the shop |
| Where a request is handled | Frankfurt, Stockholm (`eu-north-1`), Ireland (`eu-west-1`) or Paris (`eu-west-3`): AWS chooses per request. All four are in the EU; AWS states that the list of a profile tied to a geography never changes |
| Why a profile | Nova Micro is not offered in Frankfurt on its own. In Europe it runs alone only in London (`eu-west-2`), which is outside the EU |
| Price in Frankfurt | 0.046 US dollars per million tokens read, 0.184 per million tokens written. One answer of the chatbot is about 0.0002 dollars |
| Subscription | None. Models of Amazon need no AWS Marketplace subscription and no access request |
| Data | AWS states in its FAQ that inputs and outputs of Bedrock are not used to train Amazon Nova or any other model and are not shared with model providers. Nova is not among the models whose traffic Bedrock keeps for abuse detection |

The keys of AWS stay on the server. The shop and the admin panel talk to the API only.

---

## Step 1: Let the organisation use the four Regions for Bedrock

The AWS account of the shop belongs to an organisation whose service control policy `AdvancedModeRegionRestrictionSecurityControlPolicy` allows only chosen Regions (Frankfurt, and N. Virginia for the certificate of the CDN). AWS states: **when one destination Region of an inference profile is blocked by a service control policy, the request fails**, even though Frankfurt is allowed. So the three other Regions of the EU profile must be allowed too.

1. Sign in to the **management account** (`637417024956`) as the administrator.
2. Open **AWS Organizations** > **Policies** > **Service control policies** > `AdvancedModeRegionRestrictionSecurityControlPolicy` > **Edit policy**.
3. In the list of Regions of the condition `aws:RequestedRegion`, beside `eu-central-1`, add:

   ```text
   eu-north-1
   eu-west-1
   eu-west-3
   ```

4. Save.

This allows the three Regions for every service, as Frankfurt is. Nothing is created there by it: the IAM policy of Step 2 is what gives a right, and it names Bedrock and this one model only. Whoever wants the organisation policy narrower can instead exempt the action `bedrock:InvokeModel*` from the Region rule; how depends on how the policy is written, so do that only with the policy open in front of you.

If the policy `BudgetsSpendLimitDenyNewWorkloads` is still attached to the project account and Step 6 fails with an explicit deny that names it, detach it there (**AWS Organizations** > **AWS accounts** > the project account > **Policies**), as for every other new service.

## Step 2: The IAM policy

In the **project account** (`365957110117`), where the IAM user `radhe-api` lives:

1. **IAM** > **Policies** > **Create policy** > **JSON**, and paste:

   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       {
         "Sid": "AskNovaMicroThroughTheEuProfile",
         "Effect": "Allow",
         "Action": ["bedrock:InvokeModel*"],
         "Resource": [
           "arn:aws:bedrock:eu-central-1:365957110117:inference-profile/eu.amazon.nova-micro-v1:0"
         ]
       },
       {
         "Sid": "TheModelInTheRegionsOfTheProfile",
         "Effect": "Allow",
         "Action": ["bedrock:InvokeModel*"],
         "Resource": [
           "arn:aws:bedrock:eu-central-1::foundation-model/amazon.nova-micro-v1:0",
           "arn:aws:bedrock:eu-north-1::foundation-model/amazon.nova-micro-v1:0",
           "arn:aws:bedrock:eu-west-1::foundation-model/amazon.nova-micro-v1:0",
           "arn:aws:bedrock:eu-west-3::foundation-model/amazon.nova-micro-v1:0"
         ],
         "Condition": {
           "StringLike": {
             "bedrock:InferenceProfileArn": "arn:aws:bedrock:eu-central-1:365957110117:inference-profile/eu.amazon.nova-micro-v1:0"
           }
         }
       }
     ]
   }
   ```

2. Name it `RadheApiChatbot` and create it.
3. **IAM** > **Users** > `radhe-api` > **Add permissions** > **Attach policies directly** > `RadheApiChatbot`.

The first statement allows the profile, the second the model in each Region the profile can route to, and only when it is reached through this profile: AWS asks for both. The policy allows asking this one model and nothing else of Bedrock. The foundation-model ARNs have no account id; that is how AWS writes them.

**A separate user instead (optional).** If the chatbot should not share the keys of the pictures and emails, create a user `radhe-chatbot` with only this policy and an access key, and set its two values as `BEDROCK_ACCESS_KEY_ID` and `BEDROCK_SECRET_ACCESS_KEY` in Step 4.

## Step 3: Nothing to switch on in Bedrock

There is no model access to request for Amazon's own models, and no agent, knowledge base or guardrail to create. To see the model, open **Amazon Bedrock** in the Region **Europe (Frankfurt)** > **Model catalog** > **Nova Micro**; **Cross-region inference** lists the profile `eu.amazon.nova-micro-v1:0` with its Regions.

## Step 4: The variables on the server

| Variable | Default | Needed |
| --- | --- | --- |
| `BEDROCK_REGION` | `eu-central-1` | Only to call Bedrock from another Region. Leave it out |
| `BEDROCK_ACCESS_KEY_ID`, `BEDROCK_SECRET_ACCESS_KEY` | the values of `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` | Only with a separate IAM user for the chatbot. They belong together |

With the policy attached to the user `radhe-api`, whose keys the server already has, **no variable has to be added**. With a separate user, add the two `BEDROCK_*` keys in the environment of the Node.js application at Hostinger ([deployment](../architecture/deployment.md#33-environment-variables)) and restart it.

Never put a key into the admin panel, a document or a chat. The API answers whether it has keys (`status.configured`), never a value. The model, its parameters, the limits and the budgets are not variables: they are settings in the admin panel.

## Step 5: A budget alarm in AWS

The chatbot stops asking the model when its own count of the cost reaches the budget of the day or of the month (defaults: 1 and 10 US dollars). That count is the shop's estimate. As the second line, in the management account: **Billing and Cost Management** > **Budgets** > **Create budget** > **Cost budget**, filtered to the service **Amazon Bedrock**, monthly, for example 15 US dollars, with an email alert at 80 % and 100 %.

When AWS changes the price of the model, change the two prices in the settings of the chatbot (`model.inputPricePerMillion`, `model.outputPricePerMillion`), so that the count stays right. The current prices are on the [Amazon Bedrock pricing](https://aws.amazon.com/bedrock/pricing/) page (Amazon Nova, Region Europe (Frankfurt)).

## Step 6: Test

After deploying the API version that has the chatbot:

1. `npm run db:indexes` on the server, once (the indexes of the two new collections).
2. In the admin panel, **AI Chatbot** > **Try it**, or directly: `POST /v1/admin/chatbot/test` with `{ "message": "Do you have basmati rice?" }`. It works while the chatbot is still switched off for customers.
3. A `200` with an answer and `debug.tools: ["search_products"]`: the setup works. Ask a few questions in both languages, about delivery, a product, allergens, and read the answers.
4. Then switch it on (`enabled: true`). The shop shows the chat once the website has it built.

| Answer of the test | Cause | What to do |
| --- | --- | --- |
| `409 CHATBOT_NOT_CONFIGURED` | The server has no AWS keys at all | Set `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY`, or the two `BEDROCK_*` keys |
| `503`, `reason: access_denied`, the message names `bedrock:InvokeModel` and "no identity-based policy allows" | The policy of Step 2 is not attached to the user whose keys the server has, or an ARN in it is mistyped | Step 2 |
| `503`, `reason: access_denied`, the message says "explicit deny in a service control policy" | A Region of the profile is blocked by the organisation | Step 1 |
| `503`, `reason: model_not_found` | `model.id` in the settings is not a model or profile of this Region | Set it back to `eu.amazon.nova-micro-v1:0` |
| `503`, `reason: invalid_request` | Bedrock refused the request itself, for example a model without tool use | Read `details.message`; with Nova Micro this should not happen: report it |
| `503`, `reason: throttled` | More requests than the quota of the account allows | Wait; new accounts have low quotas. **Service Quotas** > **Amazon Bedrock** shows them |
| `503`, `reason: timeout` or `unavailable` | AWS did not answer in time | Try again |

The same reasons are shown in the panel for customers' questions (`status.lastFailure`); a customer only reads that the assistant is not available and how to reach customer support.

## Another model

`model.id` in the settings takes any text model of Bedrock that supports the Converse API with tool use, for example `eu.amazon.nova-lite-v1:0` (more capable; in Frankfurt 0.078 and 0.312 US dollars per million tokens at the price list of 2026-12-23, about 70 % more than Micro). For another model: add its profile and its foundation-model ARNs to the IAM policy, check the destination Regions of its profile against Step 1, and set its two prices in the settings. Models of other providers may need an AWS Marketplace subscription and may keep data for abuse detection: read their model card first.

## Checklist

- [ ] The organisation policy allows `eu-north-1`, `eu-west-1`, `eu-west-3` beside `eu-central-1`
- [ ] The policy `RadheApiChatbot` is attached to the user whose keys the server has
- [ ] `npm run db:indexes` ran on the server
- [ ] `POST /v1/admin/chatbot/test` answers a question
- [ ] An AWS budget with an alert exists for Amazon Bedrock
- [ ] The privacy policy has its paragraph about the chat assistant ([draft](../features/chatbot.md#5-privacy-and-legal))
- [ ] The chatbot is switched on in the admin panel
