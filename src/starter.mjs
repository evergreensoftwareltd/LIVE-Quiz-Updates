// Ready-made Christmas questions (editable on the host page). correct = index of the right answer
// (0 = A), or the number for "closest number wins" questions.
const c = (id, text, answers, correct) => ({ id, type: "choice", text, answers, correct, seconds: null, points: 1 });
const n = (id, text, correct, unit = "") => ({ id, type: "number", text, answers: [], correct, unit, seconds: 30, points: 1 });

export const STARTER_QUESTIONS = [
  c("x1", "In Home Alone, where are the McCallisters flying to when they leave Kevin behind?", ["London", "Paris", "New York", "Rome"], 1),
  c("x2", "How many reindeer pull Santa's sleigh, counting Rudolph?", ["7", "8", "9", "12"], 2),
  c("x3", "What is the name of the Grinch's dog?", ["Max", "Buddy", "Rex", "Scruffy"], 0),
  c("x4", "What is Frosty the Snowman's nose made of?", ["A carrot", "A button", "Coal", "A stone"], 1),
  c("x5", "In Minecraft, which mob do you build from snow blocks and a pumpkin?", ["Iron Golem", "Stray", "Snow Golem", "Polar Bear"], 2),
  c("x6", "What colour are the berries on mistletoe?", ["Red", "White", "Black", "Purple"], 1),
  c("x7", "In 'The Twelve Days of Christmas', what is given on the fifth day?", ["Gold rings", "Swans a-swimming", "French hens", "Calling birds"], 0),
  c("x8", "What is the name of the snowman in Frozen?", ["Sven", "Kristoff", "Hans", "Olaf"], 3),
  c("x9", "In which country is a KFC dinner a popular Christmas tradition?", ["USA", "Japan", "Australia", "Brazil"], 1),
  c("x10", "What is Fortnite's winter event called?", ["Frostfest", "Snowdown", "Winterfest", "Iceblast"], 2),
  c("x11", "What is Scrooge's first name in A Christmas Carol?", ["Ebenezer", "Jacob", "Bob", "Fred"], 0),
  c("x12", "Which country started the tradition of the Christmas tree?", ["England", "Norway", "USA", "Germany"], 3),
  c("x13", "In Mario Kart, what is the blue shell actually called?", ["Blue Bomb", "Spiny Shell", "Leader Shell", "Lightning Shell"], 1),
  c("x14", "How many points does a snowflake usually have?", ["4", "5", "6", "8"], 2),
  c("x15", "Which song is the best-selling single of all time?", ["Last Christmas", "All I Want for Christmas Is You", "Jingle Bell Rock", "White Christmas"], 3),
  c("x16", "What do people in the UK pull at Christmas dinner?", ["Crackers", "Wishbones", "Party poppers", "Streamers"], 0),
  n("t1", "Tie-break: in what year was Mariah Carey's 'All I Want for Christmas Is You' released?", 1994),
  n("t2", "Tie-break: how many gifts are given in total in 'The Twelve Days of Christmas'?", 364, "gifts"),
];
